//! Custom file icons (`.ico`, `.exe`, `.png`, `.svg`) for projects and subprojects:
//! pure-Rust PNG encoding, ICO & streaming PE32/PE32+ `.rsrc` icon extraction, caching,
//! portable `.tasks/icons/` import + orphan cleanup, and bounded folder discovery.

use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ts_rs::TS;

use crate::db::StoredProject;
use crate::engine::Engine;
use crate::error::{KomaError, KomaResult};
use crate::files::TASKS_DIR_NAME;
use crate::model::{
    FILE_ICON_PREFIX, ProjectConfig, SUPPORTED_ICON_EXTENSIONS, validate_optional_icon,
};
use crate::task_files::DATA_MANAGED_DIR_NAME;

/// Subfolder holding external icons imported into Koma's data folder for portability.
pub const PROJECT_ICONS_DIR_NAME: &str = "icons";
/// Folder inside `data_dir` storing `<project_uid>/<icon_file>` imported icons.
pub const DATA_PROJECT_ICONS_FOLDER: &str = "project-icons";

const MAX_DIRECT_ICON_BYTES: u64 = 4 * 1024 * 1024;
const MAX_ICON_PAYLOAD_BYTES: usize = 4 * 1024 * 1024;
const MAX_GROUP_ICON_BYTES: usize = 64 * 1024;
const MAX_DISCOVERY_DEPTH: usize = 4;
const MAX_DISCOVERY_ENTRIES: usize = 10_000;
const MAX_DISCOVERY_CANDIDATES: usize = 24;
const MAX_DISCOVERY_EXTRACT_BUDGET: usize = 64;
const MAX_ICON_CACHE_ENTRIES: usize = 256;
const MAX_ICON_DIMENSION: usize = 512;
const MAX_PE_SECTIONS: usize = 256;
const MAX_RESOURCE_DIR_ENTRIES: usize = 4096;

const PNG_MAGIC: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];

const DISCOVERY_SKIPPED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    "bin",
    "obj",
    ".venv",
    "venv",
    "__pycache__",
    ".next",
    ".nuxt",
    ".turbo",
    ".cache",
    "vendor",
    ".idea",
    ".vscode",
    ".tasks",
    ".koma",
    ".koma-data",
];

const RT_ICON: u32 = 3;
const RT_GROUP_ICON: u32 = 14;

/// Cached extracted icon data URL keyed by absolute file path and checked against mtime/size.
#[derive(Debug, Clone)]
pub(crate) struct CachedIconEntry {
    modified: Option<SystemTime>,
    size_bytes: u64,
    data_url: String,
    width: Option<u32>,
    height: Option<u32>,
}

/// Resolution result for a stored `file:<relpath>` project or subproject icon.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ResolvedFileIcon {
    pub icon: String,
    pub relative_path: String,
    pub exists: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub data_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub error: Option<String>,
}

/// A detected icon file inside a project or subproject folder, ready to preview and pick.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct DiscoveredIconCandidate {
    pub icon: String,
    pub relative_path: String,
    pub file_name: String,
    pub data_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub height: Option<u32>,
}

/// Outcome of selecting an icon file via Browse File… (referenced in place or imported into `.tasks/icons/`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct ImportProjectIconResult {
    pub icon: String,
    pub relative_path: String,
    pub imported: bool,
    pub data_url: String,
}

fn read_u16_le(bytes: &[u8], offset: usize) -> Option<u16> {
    let slice = bytes.get(offset..offset + 2)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32_le(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_i32_le(bytes: &[u8], offset: usize) -> Option<i32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(i32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn format_data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", BASE64.encode(bytes))
}

fn png_dimensions(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 24 || !bytes.starts_with(&PNG_MAGIC) || &bytes[12..16] != b"IHDR" {
        return None;
    }
    let width = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let height = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
    (width > 0 && height > 0).then_some((width, height))
}

fn file_extension_lower(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default()
}

fn is_supported_icon_path(path: &Path) -> bool {
    SUPPORTED_ICON_EXTENSIONS.contains(&file_extension_lower(path).as_str())
}

fn strip_windows_verbatim_prefix(s: &str) -> &str {
    s.strip_prefix("\\\\?\\").unwrap_or(s)
}

fn normalize_comparable_path(path: &Path) -> String {
    let resolved = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let text = resolved.to_string_lossy().replace('\\', "/");
    strip_windows_verbatim_prefix(&text.replace('/', "\\"))
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_string()
}

fn normalize_relative_if_inside(root: &Path, candidate: &Path) -> Option<String> {
    let root_norm = normalize_comparable_path(root);
    let cand_norm = normalize_comparable_path(candidate);
    if cand_norm.len() <= root_norm.len() {
        return None;
    }
    let prefix = &cand_norm[..root_norm.len()];
    if !prefix.eq_ignore_ascii_case(&root_norm) {
        return None;
    }
    let rest = cand_norm[root_norm.len()..].strip_prefix('/')?;
    if rest.is_empty() {
        return None;
    }
    let rel_path = Path::new(rest);
    if rel_path.components().any(|c| {
        matches!(
            c,
            Component::ParentDir | Component::RootDir | Component::Prefix(_) | Component::CurDir
        )
    }) {
        return None;
    }
    Some(rest.to_string())
}

fn normalize_safe_relative_dir(raw: &str) -> Option<String> {
    let trimmed = raw.trim().replace('\\', "/");
    let trimmed = trimmed.trim_matches('/');
    if trimmed.is_empty() || trimmed.contains('\0') || trimmed.contains(':') {
        return None;
    }
    let segments: Vec<&str> = trimmed.split('/').collect();
    if segments
        .iter()
        .any(|s| s.is_empty() || *s == "." || *s == "..")
    {
        return None;
    }
    Some(segments.join("/"))
}

fn sanitize_icon_stem(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.trim().to_ascii_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_dash = false;
        } else if !out.is_empty() && !prev_dash {
            out.push('-');
            prev_dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    if out.is_empty() {
        "subproject".to_string()
    } else {
        out
    }
}

/// Computes standard IEEE CRC-32 for PNG chunks.
fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = 0xffff_ffff_u32;
    for &byte in bytes {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            if crc & 1 != 0 {
                crc = (crc >> 1) ^ 0xedb8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

/// Computes Adler-32 checksum for the zlib wrapper.
fn adler32(bytes: &[u8]) -> u32 {
    const MOD_ADLER: u32 = 65_521;
    let mut a = 1_u32;
    let mut b = 0_u32;
    for &byte in bytes {
        a = (a + u32::from(byte)) % MOD_ADLER;
        b = (b + a) % MOD_ADLER;
    }
    (b << 16) | a
}

fn push_png_chunk(out: &mut Vec<u8>, chunk_type: &[u8; 4], data: &[u8]) {
    let len = u32::try_from(data.len()).unwrap_or(0);
    out.extend_from_slice(&len.to_be_bytes());
    let crc_start = out.len();
    out.extend_from_slice(chunk_type);
    out.extend_from_slice(data);
    let checksum = crc32(&out[crc_start..]);
    out.extend_from_slice(&checksum.to_be_bytes());
}

/// Encodes raw RGBA pixels into a valid PNG using stored DEFLATE blocks (no external crates).
pub(crate) fn encode_rgba_png(width: u32, height: u32, rgba: &[u8]) -> KomaResult<Vec<u8>> {
    let w = width as usize;
    let h = height as usize;
    let expected = w
        .checked_mul(h)
        .and_then(|px| px.checked_mul(4))
        .ok_or_else(|| KomaError::Validation("Icon dimensions overflow".to_string()))?;
    if width == 0 || height == 0 || rgba.len() != expected {
        return Err(KomaError::Validation(
            "Invalid RGBA icon pixel buffer".to_string(),
        ));
    }

    let row_bytes = w * 4;
    let mut raw = Vec::with_capacity((row_bytes + 1) * h);
    for y in 0..h {
        raw.push(0); // filter type: None
        let start = y * row_bytes;
        raw.extend_from_slice(&rgba[start..start + row_bytes]);
    }

    let mut zlib = Vec::with_capacity(raw.len() + 64);
    zlib.push(0x78);
    zlib.push(0x01);

    let max_block = 65_535_usize;
    let mut offset = 0_usize;
    if raw.is_empty() {
        zlib.extend_from_slice(&[0x01, 0x00, 0x00, 0xff, 0xff]);
    } else {
        while offset < raw.len() {
            let chunk_len = (raw.len() - offset).min(max_block);
            let is_final = offset + chunk_len == raw.len();
            let len_u16 = chunk_len as u16;
            zlib.push(if is_final { 0x01 } else { 0x00 });
            zlib.extend_from_slice(&len_u16.to_le_bytes());
            zlib.extend_from_slice(&(!len_u16).to_le_bytes());
            zlib.extend_from_slice(&raw[offset..offset + chunk_len]);
            offset += chunk_len;
        }
    }
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&width.to_be_bytes());
    ihdr[4..8].copy_from_slice(&height.to_be_bytes());
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // color type: RGBA
    ihdr[10] = 0; // compression
    ihdr[11] = 0; // filter
    ihdr[12] = 0; // interlace

    let mut png = Vec::with_capacity(8 + 25 + zlib.len() + 12 + 12);
    png.extend_from_slice(&PNG_MAGIC);
    push_png_chunk(&mut png, b"IHDR", &ihdr);
    push_png_chunk(&mut png, b"IDAT", &zlib);
    push_png_chunk(&mut png, b"IEND", &[]);
    Ok(png)
}

/// Decodes an ICO / `RT_ICON` frame payload (either embedded PNG or DIB with XOR + AND masks) to PNG bytes.
pub(crate) fn decode_icon_frame(payload: &[u8]) -> KomaResult<Vec<u8>> {
    if payload.starts_with(&PNG_MAGIC) {
        if payload.len() < 33 {
            return Err(KomaError::Validation(
                "Embedded PNG icon frame is truncated".to_string(),
            ));
        }
        return Ok(payload.to_vec());
    }

    if payload.len() < 40 {
        return Err(KomaError::Validation(
            "Icon DIB header is truncated".to_string(),
        ));
    }

    let bi_size = read_u32_le(payload, 0).unwrap_or(0) as usize;
    let raw_width = read_i32_le(payload, 4).unwrap_or(0);
    let raw_height = read_i32_le(payload, 8).unwrap_or(0);
    let bit_count = read_u16_le(payload, 14).unwrap_or(0);
    let compression = read_u32_le(payload, 16).unwrap_or(0);
    let clr_used = read_u32_le(payload, 32).unwrap_or(0);

    if bi_size < 40 || bi_size > payload.len() {
        return Err(KomaError::Validation(
            "Icon DIB header size is invalid".to_string(),
        ));
    }
    if raw_width <= 0 || raw_width as usize > MAX_ICON_DIMENSION {
        return Err(KomaError::Validation(
            "Icon width is out of range".to_string(),
        ));
    }
    let top_down = raw_height < 0;
    let actual_height = (raw_height.unsigned_abs() / 2) as usize;
    if actual_height == 0 || actual_height > MAX_ICON_DIMENSION {
        return Err(KomaError::Validation(
            "Icon height is out of range".to_string(),
        ));
    }
    let width = raw_width as usize;
    let height = actual_height;

    let supported_compression = compression == 0 || (compression == 3 && bit_count == 32);
    if !supported_compression {
        return Err(KomaError::Validation(format!(
            "Unsupported icon DIB compression: {compression}"
        )));
    }

    let (palette_offset, palette_count, pixel_offset) = match bit_count {
        1 | 4 | 8 => {
            let max_colors = 1_usize << bit_count;
            let count = if clr_used == 0 {
                max_colors
            } else {
                (clr_used as usize).min(256)
            };
            let palette_bytes = count
                .checked_mul(4)
                .ok_or_else(|| KomaError::Validation("Icon palette overflow".to_string()))?;
            let px_off = bi_size
                .checked_add(palette_bytes)
                .ok_or_else(|| KomaError::Validation("Icon palette offset overflow".to_string()))?;
            if px_off > payload.len() {
                return Err(KomaError::Validation(
                    "Icon palette extends past frame".to_string(),
                ));
            }
            (bi_size, count, px_off)
        }
        24 | 32 => {
            let mask_header_bytes = if compression == 3 && bi_size == 40 {
                12
            } else {
                0
            };
            let px_off = bi_size
                .checked_add(mask_header_bytes)
                .ok_or_else(|| KomaError::Validation("Icon pixel offset overflow".to_string()))?;
            (0, 0, px_off)
        }
        other => {
            return Err(KomaError::Validation(format!(
                "Unsupported icon bit depth: {other}"
            )));
        }
    };

    let xor_stride = width
        .checked_mul(usize::from(bit_count))
        .and_then(|bits| bits.checked_add(31))
        .map(|bits| (bits / 32) * 4)
        .ok_or_else(|| KomaError::Validation("Icon row stride overflow".to_string()))?;
    let xor_len = xor_stride
        .checked_mul(height)
        .ok_or_else(|| KomaError::Validation("Icon XOR size overflow".to_string()))?;
    let mask_offset = pixel_offset
        .checked_add(xor_len)
        .ok_or_else(|| KomaError::Validation("Icon XOR end overflow".to_string()))?;
    if mask_offset > payload.len() {
        return Err(KomaError::Validation(
            "Icon pixel data is truncated".to_string(),
        ));
    }

    let mask_stride = width.div_ceil(32) * 4;
    let has_and_mask = mask_stride
        .checked_mul(height)
        .and_then(|mask_len| mask_offset.checked_add(mask_len))
        .is_some_and(|end| end <= payload.len());

    let is_masked = |x: usize, src_row: usize| -> bool {
        if !has_and_mask {
            return false;
        }
        let byte_idx = mask_offset + src_row * mask_stride + (x / 8);
        let bit = 7 - (x % 8);
        ((payload[byte_idx] >> bit) & 1) != 0
    };

    let palette_color = |index: usize| -> (u8, u8, u8) {
        if index >= palette_count {
            return (0, 0, 0);
        }
        let base = palette_offset + index * 4;
        (payload[base + 2], payload[base + 1], payload[base])
    };

    let mut rgba = vec![0u8; width * height * 4];
    for y in 0..height {
        let src_row = if top_down { y } else { height - 1 - y };
        let row_start = pixel_offset + src_row * xor_stride;
        for x in 0..width {
            let dst = (y * width + x) * 4;
            match bit_count {
                32 => {
                    let src = row_start + x * 4;
                    rgba[dst] = payload[src + 2];
                    rgba[dst + 1] = payload[src + 1];
                    rgba[dst + 2] = payload[src];
                    rgba[dst + 3] = payload[src + 3];
                }
                24 => {
                    let src = row_start + x * 3;
                    rgba[dst] = payload[src + 2];
                    rgba[dst + 1] = payload[src + 1];
                    rgba[dst + 2] = payload[src];
                    rgba[dst + 3] = if is_masked(x, src_row) { 0 } else { 255 };
                }
                8 => {
                    let idx = usize::from(payload[row_start + x]);
                    let (r, g, b) = palette_color(idx);
                    rgba[dst] = r;
                    rgba[dst + 1] = g;
                    rgba[dst + 2] = b;
                    rgba[dst + 3] = if is_masked(x, src_row) { 0 } else { 255 };
                }
                4 => {
                    let byte = payload[row_start + x / 2];
                    let idx = if x % 2 == 0 { byte >> 4 } else { byte & 0x0f };
                    let (r, g, b) = palette_color(usize::from(idx));
                    rgba[dst] = r;
                    rgba[dst + 1] = g;
                    rgba[dst + 2] = b;
                    rgba[dst + 3] = if is_masked(x, src_row) { 0 } else { 255 };
                }
                1 => {
                    let byte = payload[row_start + x / 8];
                    let idx = (byte >> (7 - (x % 8))) & 1;
                    let (r, g, b) = palette_color(usize::from(idx));
                    rgba[dst] = r;
                    rgba[dst + 1] = g;
                    rgba[dst + 2] = b;
                    rgba[dst + 3] = if is_masked(x, src_row) { 0 } else { 255 };
                }
                _ => {}
            }
        }
    }

    // Legacy 32bpp icons often leave the alpha byte at 0 and rely on the 1bpp AND mask.
    if bit_count == 32 && !rgba.as_chunks::<4>().0.iter().any(|px| px[3] != 0) {
        for y in 0..height {
            let src_row = if top_down { y } else { height - 1 - y };
            for x in 0..width {
                let dst = (y * width + x) * 4;
                rgba[dst + 3] = if is_masked(x, src_row) { 0 } else { 255 };
            }
        }
    }

    encode_rgba_png(width as u32, height as u32, &rgba)
}

fn extract_ico_png(bytes: &[u8]) -> KomaResult<Vec<u8>> {
    if bytes.len() < 6 {
        return Err(KomaError::Validation("ICO file is truncated".to_string()));
    }
    let reserved = read_u16_le(bytes, 0).unwrap_or(1);
    let image_type = read_u16_le(bytes, 2).unwrap_or(0);
    let count = usize::from(read_u16_le(bytes, 4).unwrap_or(0));
    if reserved != 0 || image_type != 1 || count == 0 || count > 256 {
        return Err(KomaError::Validation("Invalid ICO header".to_string()));
    }
    let table_end = 6 + count * 16;
    if table_end > bytes.len() {
        return Err(KomaError::Validation(
            "ICO directory table is truncated".to_string(),
        ));
    }

    struct IcoCandidate {
        score: (u32, u16, bool, usize),
        start: usize,
        end: usize,
    }

    let mut candidates = Vec::with_capacity(count);
    for idx in 0..count {
        let entry = 6 + idx * 16;
        let raw_w = bytes[entry];
        let raw_h = bytes[entry + 1];
        let eff_w = if raw_w == 0 { 256 } else { u32::from(raw_w) };
        let eff_h = if raw_h == 0 { 256 } else { u32::from(raw_h) };
        let bit_count = read_u16_le(bytes, entry + 6).unwrap_or(0);
        let size = read_u32_le(bytes, entry + 8).unwrap_or(0) as usize;
        let offset = read_u32_le(bytes, entry + 12).unwrap_or(0) as usize;
        if size == 0 || size > MAX_ICON_PAYLOAD_BYTES {
            continue;
        }
        let Some(end) = offset.checked_add(size) else {
            continue;
        };
        if end > bytes.len() {
            continue;
        }
        let is_png = bytes[offset..end].starts_with(&PNG_MAGIC);
        candidates.push(IcoCandidate {
            score: (eff_w.max(eff_h), bit_count, is_png, size),
            start: offset,
            end,
        });
    }

    candidates.sort_by_key(|c| std::cmp::Reverse(c.score));
    for candidate in candidates {
        if let Ok(png) = decode_icon_frame(&bytes[candidate.start..candidate.end]) {
            return Ok(png);
        }
    }

    Err(KomaError::Validation(
        "ICO file contains no readable icon frame".to_string(),
    ))
}

#[derive(Debug, Clone, Copy)]
struct PeSection {
    virtual_address: u32,
    raw_size: u32,
    raw_ptr: u32,
}

#[derive(Debug, Clone, Copy)]
struct ResourceDirEntry {
    name_or_id: u32,
    offset_to_data: u32,
}

fn read_bytes_at(file: &mut File, offset: u64, len: usize) -> KomaResult<Vec<u8>> {
    file.seek(SeekFrom::Start(offset))?;
    let mut buf = vec![0u8; len];
    file.read_exact(&mut buf)?;
    Ok(buf)
}

fn rva_to_file_offset(sections: &[PeSection], rva: u32, len: u32) -> Option<u64> {
    let rva64 = u64::from(rva);
    let len64 = u64::from(len);
    for section in sections {
        let va64 = u64::from(section.virtual_address);
        let raw_size64 = u64::from(section.raw_size);
        let raw_ptr64 = u64::from(section.raw_ptr);
        if rva64 < va64 {
            continue;
        }
        let rel = rva64 - va64;
        if rel.checked_add(len64)? <= raw_size64 {
            return raw_ptr64.checked_add(rel);
        }
    }
    None
}

fn read_resource_dir_entries(
    file: &mut File,
    rsrc_base: u64,
    dir_offset: u32,
) -> KomaResult<Vec<ResourceDirEntry>> {
    let offset = rsrc_base
        .checked_add(u64::from(dir_offset & 0x7fff_ffff))
        .ok_or_else(|| KomaError::Validation("Resource directory offset overflow".to_string()))?;
    let header = read_bytes_at(file, offset, 16)?;
    let named_count = usize::from(read_u16_le(&header, 12).unwrap_or(0));
    let id_count = usize::from(read_u16_le(&header, 14).unwrap_or(0));
    let total = named_count + id_count;
    if total == 0 || total > MAX_RESOURCE_DIR_ENTRIES {
        return Ok(Vec::new());
    }
    let raw_entries = read_bytes_at(file, offset + 16, total * 8)?;
    let mut entries = Vec::with_capacity(total);
    for idx in 0..total {
        let base = idx * 8;
        if let (Some(name_or_id), Some(offset_to_data)) = (
            read_u32_le(&raw_entries, base),
            read_u32_le(&raw_entries, base + 4),
        ) {
            entries.push(ResourceDirEntry {
                name_or_id,
                offset_to_data,
            });
        }
    }
    Ok(entries)
}

fn resolve_first_leaf_data(
    file: &mut File,
    rsrc_base: u64,
    sections: &[PeSection],
    mut entry_offset: u32,
    max_bytes: usize,
) -> KomaResult<Vec<u8>> {
    for _ in 0..3 {
        if (entry_offset & 0x8000_0000) == 0 {
            let data_entry_off =
                rsrc_base
                    .checked_add(u64::from(entry_offset))
                    .ok_or_else(|| {
                        KomaError::Validation("Resource data offset overflow".to_string())
                    })?;
            let data_entry = read_bytes_at(file, data_entry_off, 16)?;
            let data_rva = read_u32_le(&data_entry, 0).unwrap_or(0);
            let data_size = read_u32_le(&data_entry, 4).unwrap_or(0);
            let size_usize = data_size as usize;
            if size_usize == 0 || size_usize > max_bytes {
                return Err(KomaError::Validation(
                    "Embedded icon resource size is invalid".to_string(),
                ));
            }
            let file_off = rva_to_file_offset(sections, data_rva, data_size).ok_or_else(|| {
                KomaError::Validation("Embedded icon resource RVA is out of range".to_string())
            })?;
            return read_bytes_at(file, file_off, size_usize);
        }
        let sub_entries = read_resource_dir_entries(file, rsrc_base, entry_offset)?;
        let Some(first) = sub_entries.first() else {
            return Err(KomaError::Validation(
                "Embedded icon resource directory is empty".to_string(),
            ));
        };
        entry_offset = first.offset_to_data;
    }
    Err(KomaError::Validation(
        "Embedded icon resource nesting exceeded limit".to_string(),
    ))
}

fn extract_exe_icon_png(path: &Path) -> KomaResult<Vec<u8>> {
    let mut file = File::open(path)?;
    let dos = read_bytes_at(&mut file, 0, 64)
        .map_err(|_| KomaError::Validation("Executable is too small or unreadable".to_string()))?;
    if &dos[0..2] != b"MZ" {
        return Err(KomaError::Validation(
            "File is not a valid Windows executable".to_string(),
        ));
    }
    let e_lfanew = read_u32_le(&dos, 0x3c).unwrap_or(0);
    let pe_header = read_bytes_at(&mut file, u64::from(e_lfanew), 24)
        .map_err(|_| KomaError::Validation("Executable PE header is out of range".to_string()))?;
    if &pe_header[0..4] != b"PE\0\0" {
        return Err(KomaError::Validation(
            "Executable has an invalid PE signature".to_string(),
        ));
    }
    let num_sections = usize::from(read_u16_le(&pe_header, 6).unwrap_or(0));
    let opt_header_size = usize::from(read_u16_le(&pe_header, 20).unwrap_or(0));
    if num_sections == 0
        || num_sections > MAX_PE_SECTIONS
        || !(96..=4096).contains(&opt_header_size)
    {
        return Err(KomaError::Validation(
            "Executable PE section or optional header size is invalid".to_string(),
        ));
    }

    let opt_header_offset = u64::from(e_lfanew) + 24;
    let opt_header = read_bytes_at(&mut file, opt_header_offset, opt_header_size)?;
    let magic = read_u16_le(&opt_header, 0).unwrap_or(0);
    let (num_rva_off, data_dir_off) = match magic {
        0x10b => (92_usize, 96_usize),   // PE32
        0x20b => (108_usize, 112_usize), // PE32+
        _ => {
            return Err(KomaError::Validation(
                "Unsupported PE optional header format".to_string(),
            ));
        }
    };
    if opt_header_size < data_dir_off + 24 {
        return Err(KomaError::Validation(
            "Executable has no resource data directory".to_string(),
        ));
    }
    let num_rva = read_u32_le(&opt_header, num_rva_off).unwrap_or(0);
    if num_rva <= 2 {
        return Err(KomaError::Validation(
            "Executable contains no embedded icon".to_string(),
        ));
    }
    let rsrc_rva = read_u32_le(&opt_header, data_dir_off + 16).unwrap_or(0);
    let rsrc_size = read_u32_le(&opt_header, data_dir_off + 20).unwrap_or(0);
    if rsrc_rva == 0 || rsrc_size == 0 {
        return Err(KomaError::Validation(
            "Executable contains no embedded icon".to_string(),
        ));
    }

    let sec_offset = opt_header_offset + opt_header_size as u64;
    let sec_bytes = read_bytes_at(&mut file, sec_offset, num_sections * 40)?;
    let mut sections = Vec::with_capacity(num_sections);
    for idx in 0..num_sections {
        let base = idx * 40;
        let virtual_address = read_u32_le(&sec_bytes, base + 12).unwrap_or(0);
        let raw_size = read_u32_le(&sec_bytes, base + 16).unwrap_or(0);
        let raw_ptr = read_u32_le(&sec_bytes, base + 20).unwrap_or(0);
        sections.push(PeSection {
            virtual_address,
            raw_size,
            raw_ptr,
        });
    }

    let rsrc_base = rva_to_file_offset(&sections, rsrc_rva, 16).ok_or_else(|| {
        KomaError::Validation("Executable resource section offset is invalid".to_string())
    })?;

    let root_entries = read_resource_dir_entries(&mut file, rsrc_base, 0)?;
    let group_dir = root_entries
        .iter()
        .find(|e| (e.name_or_id & 0x8000_0000) == 0 && e.name_or_id == RT_GROUP_ICON);
    let icon_dir = root_entries
        .iter()
        .find(|e| (e.name_or_id & 0x8000_0000) == 0 && e.name_or_id == RT_ICON);
    let (Some(group_dir), Some(icon_dir)) = (group_dir, icon_dir) else {
        return Err(KomaError::Validation(
            "Executable contains no embedded icon".to_string(),
        ));
    };

    let icon_entries = read_resource_dir_entries(&mut file, rsrc_base, icon_dir.offset_to_data)?;
    let mut icon_map: HashMap<u16, u32> = HashMap::new();
    for entry in icon_entries {
        if (entry.name_or_id & 0x8000_0000) == 0
            && let Ok(id) = u16::try_from(entry.name_or_id)
        {
            icon_map.insert(id, entry.offset_to_data);
        }
    }

    let group_entries = read_resource_dir_entries(&mut file, rsrc_base, group_dir.offset_to_data)?;
    for group in group_entries {
        let Ok(grp_bytes) = resolve_first_leaf_data(
            &mut file,
            rsrc_base,
            &sections,
            group.offset_to_data,
            MAX_GROUP_ICON_BYTES,
        ) else {
            continue;
        };
        if grp_bytes.len() < 6 {
            continue;
        }
        let reserved = read_u16_le(&grp_bytes, 0).unwrap_or(1);
        let res_type = read_u16_le(&grp_bytes, 2).unwrap_or(0);
        let count = usize::from(read_u16_le(&grp_bytes, 4).unwrap_or(0));
        if reserved != 0 || res_type != 1 || count == 0 || 6 + count * 14 > grp_bytes.len() {
            continue;
        }

        let mut ranked = Vec::with_capacity(count);
        for idx in 0..count {
            let base = 6 + idx * 14;
            let raw_w = grp_bytes[base];
            let raw_h = grp_bytes[base + 1];
            let eff_w = if raw_w == 0 { 256 } else { u32::from(raw_w) };
            let eff_h = if raw_h == 0 { 256 } else { u32::from(raw_h) };
            let bit_count = read_u16_le(&grp_bytes, base + 6).unwrap_or(0);
            let bytes_in_res = read_u32_le(&grp_bytes, base + 8).unwrap_or(0);
            let icon_id = read_u16_le(&grp_bytes, base + 12).unwrap_or(0);
            ranked.push(((eff_w.max(eff_h), bit_count, bytes_in_res), icon_id));
        }
        ranked.sort_by_key(|(score, _)| std::cmp::Reverse(*score));

        for (_, icon_id) in ranked {
            let Some(&icon_entry_offset) = icon_map.get(&icon_id) else {
                continue;
            };
            let Ok(payload) = resolve_first_leaf_data(
                &mut file,
                rsrc_base,
                &sections,
                icon_entry_offset,
                MAX_ICON_PAYLOAD_BYTES,
            ) else {
                continue;
            };
            if let Ok(png) = decode_icon_frame(&payload) {
                return Ok(png);
            }
        }
    }

    Err(KomaError::Validation(
        "Executable contains no readable icon".to_string(),
    ))
}

/// Extracts a browser-renderable image asset (`image/png` or `image/svg+xml`) from `.ico`, `.exe`, `.png`, or `.svg`.
pub(crate) fn extract_icon_asset(path: &Path) -> KomaResult<(&'static str, Vec<u8>)> {
    let ext = file_extension_lower(path);
    match ext.as_str() {
        "png" => {
            let meta = fs::metadata(path)?;
            if meta.len() > MAX_DIRECT_ICON_BYTES {
                return Err(KomaError::Validation(
                    "PNG icon file exceeds the 4 MB limit".to_string(),
                ));
            }
            let bytes = fs::read(path)?;
            if !bytes.starts_with(&PNG_MAGIC) {
                return Err(KomaError::Validation(
                    "File is not a valid PNG image".to_string(),
                ));
            }
            Ok(("image/png", bytes))
        }
        "svg" => {
            let meta = fs::metadata(path)?;
            if meta.len() > MAX_DIRECT_ICON_BYTES {
                return Err(KomaError::Validation(
                    "SVG icon file exceeds the 4 MB limit".to_string(),
                ));
            }
            let bytes = fs::read(path)?;
            let text = std::str::from_utf8(&bytes)
                .map_err(|_| KomaError::Validation("SVG icon file must be UTF-8".to_string()))?;
            if !text.to_ascii_lowercase().contains("<svg") {
                return Err(KomaError::Validation(
                    "File does not appear to be a valid SVG".to_string(),
                ));
            }
            Ok(("image/svg+xml", bytes))
        }
        "ico" => {
            let meta = fs::metadata(path)?;
            if meta.len() > MAX_DIRECT_ICON_BYTES {
                return Err(KomaError::Validation(
                    "ICO icon file exceeds the 4 MB limit".to_string(),
                ));
            }
            let bytes = fs::read(path)?;
            let png = extract_ico_png(&bytes)?;
            Ok(("image/png", png))
        }
        "exe" => {
            let png = extract_exe_icon_png(path)?;
            Ok(("image/png", png))
        }
        _ => Err(KomaError::Validation(format!(
            "Icon file must be one of {}",
            SUPPORTED_ICON_EXTENSIONS.join(", ")
        ))),
    }
}

fn is_icon_like_image(path: &Path) -> bool {
    let parent_name = path
        .parent()
        .and_then(|p| p.file_name())
        .and_then(|n| n.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let in_icons_dir = parent_name == "icons" || parent_name == "icon";
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();

    if in_icons_dir {
        return true;
    }
    matches!(
        stem.as_str(),
        "icon" | "appicon" | "app-icon" | "app_icon" | "favicon" | "logo" | "brand"
    ) || stem.starts_with("icon-")
        || stem.starts_with("icon_")
        || stem.starts_with("app-icon")
        || stem.starts_with("favicon")
        || stem.ends_with("-icon")
        || stem.ends_with("_icon")
}

/// Physical directory storing imported external icons for `project_uid` (`<data_dir>/project-icons/<project_uid>`,
/// falling back to `<project_root>/.koma-data/icons` only for in-memory test engines).
pub fn owned_project_icons_dir(
    data_dir: Option<&Path>,
    project_uid: &str,
    project_root: &Path,
) -> PathBuf {
    match data_dir {
        Some(dir) => dir.join(DATA_PROJECT_ICONS_FOLDER).join(project_uid),
        None => project_root
            .join(DATA_MANAGED_DIR_NAME)
            .join(PROJECT_ICONS_DIR_NAME),
    }
}

/// Extracts the bare icon filename if `relative_path` points to a Koma-managed imported icon
/// (matching both `.koma-data/icons/<name>` and legacy `.tasks/icons/<name>`).
pub fn strip_owned_icon_file_name(relative_path: &str) -> Option<&str> {
    let norm = relative_path.trim();
    for prefix in [
        format!("{DATA_MANAGED_DIR_NAME}/{PROJECT_ICONS_DIR_NAME}/"),
        format!("{TASKS_DIR_NAME}/{PROJECT_ICONS_DIR_NAME}/"),
    ] {
        if norm.len() > prefix.len()
            && norm
                .as_bytes()
                .get(..prefix.len())
                .is_some_and(|head| head.eq_ignore_ascii_case(prefix.as_bytes()))
        {
            let rest = &norm[prefix.len()..];
            if !rest.is_empty() && !rest.contains('/') && !rest.contains('\\') && rest != ".." {
                return Some(rest);
            }
        }
    }
    None
}

/// Removes any files in Koma's managed icon folder for `project_uid` that are no longer referenced
/// by the project or any of its subprojects, and deletes the folder itself once empty.
pub(crate) fn cleanup_unused_imported_icons(
    data_dir: Option<&Path>,
    project_uid: &str,
    project_root: &Path,
    config: &ProjectConfig,
) {
    let icons_dir = owned_project_icons_dir(data_dir, project_uid, project_root);
    if !icons_dir.is_dir() {
        return;
    }

    let mut keep_names = HashSet::new();
    for icon in std::iter::once(config.icon.as_deref())
        .chain(config.subprojects.iter().map(|s| s.icon.as_deref()))
        .flatten()
    {
        if let Some(rel) = icon.strip_prefix(FILE_ICON_PREFIX) {
            let clean = rel.replace('\\', "/");
            if let Some(file_name) = strip_owned_icon_file_name(&clean) {
                keep_names.insert(file_name.to_ascii_lowercase());
            }
        }
    }

    let Ok(entries) = fs::read_dir(&icons_dir) else {
        return;
    };
    let mut any_left = false;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            any_left = true;
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
            any_left = true;
            continue;
        };
        if !keep_names.contains(&file_name.to_ascii_lowercase()) {
            if fs::remove_file(&path).is_err() {
                any_left = true;
            }
        } else {
            any_left = true;
        }
    }

    if !any_left {
        let _ = fs::remove_dir(&icons_dir);
    }
}

impl Engine {
    fn cached_icon_asset(&self, abs_path: &Path) -> KomaResult<(String, Option<u32>, Option<u32>)> {
        let meta = fs::metadata(abs_path)?;
        if !meta.is_file() {
            return Err(KomaError::NotFound("Icon file does not exist".to_string()));
        }
        let modified = meta.modified().ok();
        let size_bytes = meta.len();

        if let Ok(cache) = self.icon_cache.lock()
            && let Some(entry) = cache.get(abs_path)
            && entry.modified == modified
            && entry.size_bytes == size_bytes
        {
            return Ok((entry.data_url.clone(), entry.width, entry.height));
        }

        let (mime, bytes) = extract_icon_asset(abs_path)?;
        let (width, height) = if mime == "image/png" {
            png_dimensions(&bytes).unzip()
        } else {
            (None, None)
        };
        let data_url = format_data_url(mime, &bytes);

        if let Ok(mut cache) = self.icon_cache.lock() {
            if cache.len() >= MAX_ICON_CACHE_ENTRIES {
                cache.clear();
            }
            cache.insert(
                abs_path.to_path_buf(),
                CachedIconEntry {
                    modified,
                    size_bytes,
                    data_url: data_url.clone(),
                    width,
                    height,
                },
            );
        }

        Ok((data_url, width, height))
    }

    fn cached_icon_data_url(&self, abs_path: &Path) -> KomaResult<String> {
        self.cached_icon_asset(abs_path).map(|(url, _, _)| url)
    }

    /// The icon Windows shows for the project's folder, as an image data URL. `None` without one, or
    /// when it can't be read. It is read again each time (Koma keeps no copy), so it follows the
    /// folder, and its file may be anywhere on this PC.
    pub fn project_folder_icon(&self, project_uid: &str) -> KomaResult<Option<String>> {
        let project = self.require_project(project_uid)?;
        let Some(icon) = fuzen_folder_icon::folder_icon(Path::new(&project.path)) else {
            return Ok(None);
        };
        if icon.index == 0 && is_supported_icon_path(&icon.path) {
            return Ok(self.cached_icon_data_url(&icon.path).ok());
        }
        // Another icon of a file, or a library such as shell32.dll: Windows picks it out.
        Ok(fuzen_folder_icon::extract_icon_png(&icon.path, icon.index)
            .ok()
            .map(|png| format_data_url("image/png", &png)))
    }

    /// Where a project's file icon is, and whether Koma keeps it in its own folder.
    pub(crate) fn icon_file_on_disk(
        &self,
        project: &StoredProject,
        relative_path: &str,
    ) -> (PathBuf, bool) {
        let root = Path::new(&project.path);
        let Some(file_name) = strip_owned_icon_file_name(relative_path) else {
            return (root.join(relative_path), false);
        };
        let primary = owned_project_icons_dir(self.data_dir(), &project.uid, root).join(file_name);
        if primary.is_file() {
            (primary, true)
        } else {
            (root.join(relative_path), true)
        }
    }

    /// Resolves a stored `file:<relpath>` icon into a cached image data URL or a clean missing-file fallback.
    pub fn resolve_project_file_icon(
        &self,
        project_uid: &str,
        icon: &str,
    ) -> KomaResult<ResolvedFileIcon> {
        validate_optional_icon("Project", Some(icon))?;
        let Some(relative_path) = icon.strip_prefix(FILE_ICON_PREFIX) else {
            return Err(KomaError::Validation(format!(
                "Expected a file icon starting with '{FILE_ICON_PREFIX}', got '{icon}'"
            )));
        };
        let project = self.require_project(project_uid)?;
        let root = Path::new(&project.path);
        let (abs, is_managed_icon) = self.icon_file_on_disk(&project, relative_path);

        let Ok(meta) = fs::metadata(&abs) else {
            return Ok(ResolvedFileIcon {
                icon: icon.to_string(),
                relative_path: relative_path.to_string(),
                exists: false,
                data_url: None,
                error: Some("Icon file not found".to_string()),
            });
        };
        if !meta.is_file() {
            return Ok(ResolvedFileIcon {
                icon: icon.to_string(),
                relative_path: relative_path.to_string(),
                exists: false,
                data_url: None,
                error: Some("Icon path is not a file".to_string()),
            });
        }

        if !is_managed_icon && normalize_relative_if_inside(root, &abs).is_none() {
            return Ok(ResolvedFileIcon {
                icon: icon.to_string(),
                relative_path: relative_path.to_string(),
                exists: false,
                data_url: None,
                error: Some("Icon file resolves outside the project folder".to_string()),
            });
        }

        match self.cached_icon_data_url(&abs) {
            Ok(data_url) => Ok(ResolvedFileIcon {
                icon: icon.to_string(),
                relative_path: relative_path.to_string(),
                exists: true,
                data_url: Some(data_url),
                error: None,
            }),
            Err(err) => Ok(ResolvedFileIcon {
                icon: icon.to_string(),
                relative_path: relative_path.to_string(),
                exists: false,
                data_url: None,
                error: Some(err.to_string()),
            }),
        }
    }

    /// Selects a file icon for a project or subproject: references files inside the project in place
    /// and imports external files into `.tasks/icons/` (extracting `.exe`/`.ico` to PNG).
    pub fn import_project_icon(
        &self,
        project_uid: &str,
        subproject_id: Option<&str>,
        source_path: &str,
    ) -> KomaResult<ImportProjectIconResult> {
        let project = self.require_project(project_uid)?;
        let root = Path::new(&project.path);
        let source = Path::new(source_path.trim());
        let meta = fs::metadata(source)
            .map_err(|_| KomaError::NotFound(format!("Icon file '{source_path}' was not found")))?;
        if !meta.is_file() {
            return Err(KomaError::Validation(format!(
                "'{source_path}' is not a file"
            )));
        }
        if !is_supported_icon_path(source) {
            return Err(KomaError::Validation(format!(
                "Icon file must be one of {}",
                SUPPORTED_ICON_EXTENSIONS.join(", ")
            )));
        }

        let (mime, asset_bytes) = extract_icon_asset(source)?;
        let (width, height) = if mime == "image/png" {
            png_dimensions(&asset_bytes).unzip()
        } else {
            (None, None)
        };
        let data_url = format_data_url(mime, &asset_bytes);

        if let Some(rel) = normalize_relative_if_inside(root, source) {
            let icon = format!("{FILE_ICON_PREFIX}{rel}");
            validate_optional_icon("Project", Some(&icon))?;
            if let Ok(mut cache) = self.icon_cache.lock() {
                if cache.len() >= MAX_ICON_CACHE_ENTRIES {
                    cache.clear();
                }
                cache.insert(
                    source.to_path_buf(),
                    CachedIconEntry {
                        modified: meta.modified().ok(),
                        size_bytes: meta.len(),
                        data_url: data_url.clone(),
                        width,
                        height,
                    },
                );
            }
            return Ok(ImportProjectIconResult {
                icon,
                relative_path: rel,
                imported: false,
                data_url,
            });
        }

        let digest = Sha256::digest(&asset_bytes);
        let hash_hex: String = digest.iter().take(4).map(|b| format!("{b:02x}")).collect();
        let stem = match subproject_id.map(str::trim).filter(|s| !s.is_empty()) {
            Some(sub_id) => format!("subproject-{}", sanitize_icon_stem(sub_id)),
            None => "project".to_string(),
        };
        let ext = if mime == "image/svg+xml" {
            "svg"
        } else {
            "png"
        };
        let file_name = format!("{stem}-{hash_hex}.{ext}");
        let rel = format!("{DATA_MANAGED_DIR_NAME}/{PROJECT_ICONS_DIR_NAME}/{file_name}");
        let icons_dir = owned_project_icons_dir(self.data_dir(), &project.uid, root);
        fs::create_dir_all(&icons_dir)?;
        let dest = icons_dir.join(&file_name);
        fs::write(&dest, &asset_bytes)?;
        let _ = self.db().record_mutation();

        if let Ok(dest_meta) = fs::metadata(&dest)
            && let Ok(mut cache) = self.icon_cache.lock()
        {
            if cache.len() >= MAX_ICON_CACHE_ENTRIES {
                cache.clear();
            }
            cache.insert(
                dest,
                CachedIconEntry {
                    modified: dest_meta.modified().ok(),
                    size_bytes: dest_meta.len(),
                    data_url: data_url.clone(),
                    width,
                    height,
                },
            );
        }

        Ok(ImportProjectIconResult {
            icon: format!("{FILE_ICON_PREFIX}{rel}"),
            relative_path: rel,
            imported: true,
            data_url,
        })
    }

    /// Removes any unreferenced imported icon files for `project_uid`.
    pub fn cleanup_unused_project_icons(&self, project_uid: &str) -> KomaResult<()> {
        let project = self.require_project(project_uid)?;
        cleanup_unused_imported_icons(
            self.data_dir(),
            &project.uid,
            Path::new(&project.path),
            &project.config,
        );
        Ok(())
    }

    /// Scans the project folder (or a subproject's folder when valid) for icon candidates.
    pub fn discover_project_icons(
        &self,
        project_uid: &str,
        subproject_folder: Option<&str>,
    ) -> KomaResult<Vec<DiscoveredIconCandidate>> {
        let project = self.require_project(project_uid)?;
        let project_root = Path::new(&project.path);
        let scan_root = subproject_folder
            .and_then(normalize_safe_relative_dir)
            .map(|rel| project_root.join(rel))
            .filter(|dir| dir.is_dir() && normalize_relative_if_inside(project_root, dir).is_some())
            .unwrap_or_else(|| project_root.to_path_buf());

        let mut queue = VecDeque::new();
        queue.push_back((scan_root, 0_usize));
        let mut visited = 0_usize;

        struct DiscoveryHit {
            sort_key: (u8, usize, String),
            relative_path: String,
            file_name: String,
            abs_path: PathBuf,
        }

        let mut raw_hits: Vec<DiscoveryHit> = Vec::new();
        while let Some((dir, depth)) = queue.pop_front() {
            if visited >= MAX_DISCOVERY_ENTRIES {
                break;
            }
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                if visited >= MAX_DISCOVERY_ENTRIES {
                    break;
                }
                visited += 1;
                let path = entry.path();
                let Ok(file_type) = entry.file_type() else {
                    continue;
                };
                if file_type.is_symlink() {
                    continue;
                }
                let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if file_type.is_dir() {
                    if depth < MAX_DISCOVERY_DEPTH
                        && !DISCOVERY_SKIPPED_DIRS
                            .iter()
                            .any(|skip| skip.eq_ignore_ascii_case(name))
                    {
                        queue.push_back((path, depth + 1));
                    }
                    continue;
                }
                if !file_type.is_file() {
                    continue;
                }

                let ext = file_extension_lower(&path);
                let tier = match ext.as_str() {
                    "svg" if is_icon_like_image(&path) => 0_u8,
                    "ico" => 1_u8,
                    "exe" => 2_u8,
                    "png" if is_icon_like_image(&path) => 3_u8,
                    _ => continue,
                };

                let Some(rel) = normalize_relative_if_inside(project_root, &path) else {
                    continue;
                };
                raw_hits.push(DiscoveryHit {
                    sort_key: (tier, depth, rel.to_ascii_lowercase()),
                    relative_path: rel,
                    file_name: name.to_string(),
                    abs_path: path,
                });
            }
        }

        raw_hits.sort_by(|a, b| a.sort_key.cmp(&b.sort_key));

        let mut extracted = Vec::new();
        for hit in raw_hits {
            if extracted.len() >= MAX_DISCOVERY_EXTRACT_BUDGET {
                break;
            }
            let Ok((data_url, width, height)) = self.cached_icon_asset(&hit.abs_path) else {
                continue;
            };
            let icon = format!("{FILE_ICON_PREFIX}{}", hit.relative_path);
            if validate_optional_icon("Project", Some(&icon)).is_err() {
                continue;
            }
            let area = u64::from(width.unwrap_or(0)) * u64::from(height.unwrap_or(0));
            let max_dim = width.unwrap_or(0).max(height.unwrap_or(0));
            extracted.push((
                (
                    hit.sort_key.0,
                    std::cmp::Reverse(area),
                    std::cmp::Reverse(max_dim),
                    hit.sort_key.1,
                    hit.sort_key.2,
                ),
                DiscoveredIconCandidate {
                    icon,
                    relative_path: hit.relative_path,
                    file_name: hit.file_name,
                    data_url,
                    width,
                    height,
                },
            ));
        }

        extracted.sort_by(|a, b| a.0.cmp(&b.0));
        extracted.truncate(MAX_DISCOVERY_CANDIDATES);

        Ok(extracted.into_iter().map(|(_, cand)| cand).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::SubprojectDef;
    use tempfile::TempDir;

    fn make_dib_icon_frame(
        width: u32,
        height: u32,
        bit_count: u16,
        zero_alpha_32: bool,
    ) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&40_u32.to_le_bytes()); // biSize
        out.extend_from_slice(&(width as i32).to_le_bytes());
        out.extend_from_slice(&((height * 2) as i32).to_le_bytes()); // XOR + AND
        out.extend_from_slice(&1_u16.to_le_bytes()); // biPlanes
        out.extend_from_slice(&bit_count.to_le_bytes());
        out.extend_from_slice(&0_u32.to_le_bytes()); // BI_RGB
        out.extend_from_slice(&0_u32.to_le_bytes()); // biSizeImage
        out.extend_from_slice(&0_i32.to_le_bytes());
        out.extend_from_slice(&0_i32.to_le_bytes());
        out.extend_from_slice(&0_u32.to_le_bytes()); // clrUsed
        out.extend_from_slice(&0_u32.to_le_bytes());

        if matches!(bit_count, 1 | 4 | 8) {
            let count = 1_usize << bit_count;
            for i in 0..count {
                // Palette BGRA: index 1 is red.
                if i == 1 {
                    out.extend_from_slice(&[0, 0, 255, 0]);
                } else {
                    out.extend_from_slice(&[0, 0, 0, 0]);
                }
            }
        }

        let xor_stride = (width as usize * usize::from(bit_count)).div_ceil(32) * 4;
        let mut xor_data = vec![0u8; xor_stride * height as usize];
        for y in 0..height as usize {
            for x in 0..width as usize {
                let row = y * xor_stride;
                match bit_count {
                    32 => {
                        xor_data[row + x * 4] = 255; // B
                        xor_data[row + x * 4 + 1] = 128; // G
                        xor_data[row + x * 4 + 2] = 0; // R
                        xor_data[row + x * 4 + 3] = if zero_alpha_32 { 0 } else { 200 };
                    }
                    24 => {
                        xor_data[row + x * 3] = 0;
                        xor_data[row + x * 3 + 1] = 200;
                        xor_data[row + x * 3 + 2] = 10;
                    }
                    8 => {
                        xor_data[row + x] = 1;
                    }
                    4 => {
                        let byte = &mut xor_data[row + x / 2];
                        if x % 2 == 0 {
                            *byte |= 0x10;
                        } else {
                            *byte |= 0x01;
                        }
                    }
                    1 => {
                        xor_data[row + x / 8] |= 1 << (7 - (x % 8));
                    }
                    _ => {}
                }
            }
        }
        out.extend_from_slice(&xor_data);

        let mask_stride = (width as usize).div_ceil(32) * 4;
        let mut mask_data = vec![0u8; mask_stride * height as usize];
        // Mask out pixel (0, 0) (bottom-left row in bottom-up DIB).
        mask_data[0] = 0b1000_0000;
        out.extend_from_slice(&mask_data);
        out
    }

    fn make_ico_bytes(frames: &[(u8, u8, u16, Vec<u8>)]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&0_u16.to_le_bytes());
        out.extend_from_slice(&1_u16.to_le_bytes());
        out.extend_from_slice(&(frames.len() as u16).to_le_bytes());
        let mut offset = 6 + frames.len() * 16;
        for (w, h, bpp, payload) in frames {
            out.push(*w);
            out.push(*h);
            out.push(0);
            out.push(0);
            out.extend_from_slice(&1_u16.to_le_bytes());
            out.extend_from_slice(&bpp.to_le_bytes());
            out.extend_from_slice(&(payload.len() as u32).to_le_bytes());
            out.extend_from_slice(&(offset as u32).to_le_bytes());
            offset += payload.len();
        }
        for (_, _, _, payload) in frames {
            out.extend_from_slice(payload);
        }
        out
    }

    fn make_synthetic_pe(is_pe32_plus: bool, icon_frames: &[(u8, u8, u16, Vec<u8>)]) -> Vec<u8> {
        let e_lfanew = 0x80_usize;
        let opt_size = if is_pe32_plus { 240_usize } else { 224_usize };
        let sec_table_off = e_lfanew + 24 + opt_size;
        let rsrc_file_off = 0x200_usize;
        let rsrc_va = 0x2000_u32;

        // Build .rsrc section contents:
        // Level 1 (0x00): 2 ID entries (RT_ICON=3, RT_GROUP_ICON=14)
        // Level 2 RT_ICON (0x20): N ID entries (1..=N)
        // Level 2 RT_GROUP_ICON (after): 1 ID entry (1)
        // Level 3 dirs: 1 lang entry each (0x0409)
        // Data entries + raw payloads.
        let mut rsrc = vec![0u8; 0x20];
        let write_dir_header = |buf: &mut [u8], off: usize, id_count: u16| {
            buf[off + 14..off + 16].copy_from_slice(&id_count.to_le_bytes());
        };
        let write_entry = |buf: &mut [u8], off: usize, id: u32, target: u32| {
            buf[off..off + 4].copy_from_slice(&id.to_le_bytes());
            buf[off + 4..off + 8].copy_from_slice(&target.to_le_bytes());
        };

        write_dir_header(&mut rsrc, 0, 2);
        let l2_icon_off = rsrc.len() as u32;
        write_entry(&mut rsrc, 16, RT_ICON, 0x8000_0000 | l2_icon_off);
        rsrc.resize(rsrc.len() + 16 + icon_frames.len() * 8, 0);
        write_dir_header(&mut rsrc, l2_icon_off as usize, icon_frames.len() as u16);

        let l2_group_off = rsrc.len() as u32;
        write_entry(&mut rsrc, 24, RT_GROUP_ICON, 0x8000_0000 | l2_group_off);
        rsrc.resize(rsrc.len() + 16 + 8, 0);
        write_dir_header(&mut rsrc, l2_group_off as usize, 1);

        // Level 3 directories and data entries for each RT_ICON.
        let mut icon_data_entry_offs = Vec::new();
        for i in 0..icon_frames.len() {
            let l3_off = rsrc.len() as u32;
            write_entry(
                &mut rsrc,
                l2_icon_off as usize + 16 + i * 8,
                (i + 1) as u32,
                0x8000_0000 | l3_off,
            );
            rsrc.resize(rsrc.len() + 16 + 8, 0);
            write_dir_header(&mut rsrc, l3_off as usize, 1);
            let data_entry_off = rsrc.len() as u32;
            write_entry(&mut rsrc, l3_off as usize + 16, 0x0409, data_entry_off);
            rsrc.resize(rsrc.len() + 16, 0);
            icon_data_entry_offs.push(data_entry_off as usize);
        }

        // Level 3 directory and data entry for RT_GROUP_ICON.
        let grp_l3_off = rsrc.len() as u32;
        write_entry(
            &mut rsrc,
            l2_group_off as usize + 16,
            1,
            0x8000_0000 | grp_l3_off,
        );
        rsrc.resize(rsrc.len() + 16 + 8, 0);
        write_dir_header(&mut rsrc, grp_l3_off as usize, 1);
        let grp_data_entry_off = rsrc.len() as u32;
        write_entry(
            &mut rsrc,
            grp_l3_off as usize + 16,
            0x0409,
            grp_data_entry_off,
        );
        rsrc.resize(rsrc.len() + 16, 0);

        // Write icon payloads.
        for (i, (_, _, _, payload)) in icon_frames.iter().enumerate() {
            let payload_off = rsrc.len() as u32;
            rsrc.extend_from_slice(payload);
            let de = icon_data_entry_offs[i];
            rsrc[de..de + 4].copy_from_slice(&(rsrc_va + payload_off).to_le_bytes());
            rsrc[de + 4..de + 8].copy_from_slice(&(payload.len() as u32).to_le_bytes());
        }

        // Write GRPICONDIR payload.
        let grp_payload_off = rsrc.len() as u32;
        let mut grp = Vec::new();
        grp.extend_from_slice(&0_u16.to_le_bytes());
        grp.extend_from_slice(&1_u16.to_le_bytes());
        grp.extend_from_slice(&(icon_frames.len() as u16).to_le_bytes());
        for (i, (w, h, bpp, payload)) in icon_frames.iter().enumerate() {
            grp.push(*w);
            grp.push(*h);
            grp.push(0);
            grp.push(0);
            grp.extend_from_slice(&1_u16.to_le_bytes());
            grp.extend_from_slice(&bpp.to_le_bytes());
            grp.extend_from_slice(&(payload.len() as u32).to_le_bytes());
            grp.extend_from_slice(&((i + 1) as u16).to_le_bytes());
        }
        rsrc.extend_from_slice(&grp);
        let gde = grp_data_entry_off as usize;
        rsrc[gde..gde + 4].copy_from_slice(&(rsrc_va + grp_payload_off).to_le_bytes());
        rsrc[gde + 4..gde + 8].copy_from_slice(&(grp.len() as u32).to_le_bytes());

        let rsrc_size = rsrc.len() as u32;
        let mut pe = vec![0u8; rsrc_file_off + rsrc.len()];
        pe[0..2].copy_from_slice(b"MZ");
        pe[0x3c..0x40].copy_from_slice(&(e_lfanew as u32).to_le_bytes());
        pe[e_lfanew..e_lfanew + 4].copy_from_slice(b"PE\0\0");
        pe[e_lfanew + 6..e_lfanew + 8].copy_from_slice(&1_u16.to_le_bytes()); // num sections
        pe[e_lfanew + 20..e_lfanew + 22].copy_from_slice(&(opt_size as u16).to_le_bytes());

        let opt_off = e_lfanew + 24;
        let magic: u16 = if is_pe32_plus { 0x20b } else { 0x10b };
        let (num_rva_off, data_dir_off) = if is_pe32_plus { (108, 112) } else { (92, 96) };
        pe[opt_off..opt_off + 2].copy_from_slice(&magic.to_le_bytes());
        pe[opt_off + num_rva_off..opt_off + num_rva_off + 4].copy_from_slice(&16_u32.to_le_bytes());
        pe[opt_off + data_dir_off + 16..opt_off + data_dir_off + 20]
            .copy_from_slice(&rsrc_va.to_le_bytes());
        pe[opt_off + data_dir_off + 20..opt_off + data_dir_off + 24]
            .copy_from_slice(&rsrc_size.to_le_bytes());

        // Single .rsrc section header.
        pe[sec_table_off..sec_table_off + 5].copy_from_slice(b".rsrc");
        pe[sec_table_off + 8..sec_table_off + 12].copy_from_slice(&rsrc_size.to_le_bytes());
        pe[sec_table_off + 12..sec_table_off + 16].copy_from_slice(&rsrc_va.to_le_bytes());
        pe[sec_table_off + 16..sec_table_off + 20].copy_from_slice(&rsrc_size.to_le_bytes());
        pe[sec_table_off + 20..sec_table_off + 24]
            .copy_from_slice(&(rsrc_file_off as u32).to_le_bytes());
        pe[rsrc_file_off..rsrc_file_off + rsrc.len()].copy_from_slice(&rsrc);
        pe
    }

    #[test]
    fn encodes_png_and_decodes_ico_formats_including_real_app_icon() {
        let png = encode_rgba_png(
            2,
            2,
            &[255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0],
        )
        .expect("encode png");
        assert!(png.starts_with(&PNG_MAGIC));
        assert!(png.ends_with(b"IEND\xae\x42\x60\x82"));

        // DIB variants: 32bpp alpha, 32bpp zero-alpha + AND mask, 24bpp, 8bpp, 4bpp, 1bpp.
        for (bpp, zero_alpha) in [
            (32, false),
            (32, true),
            (24, false),
            (8, false),
            (4, false),
            (1, false),
        ] {
            let frame = make_dib_icon_frame(4, 4, bpp, zero_alpha);
            let decoded = decode_icon_frame(&frame).expect("decode dib frame");
            assert!(
                decoded.starts_with(&PNG_MAGIC),
                "bpp={bpp} zero={zero_alpha}"
            );
        }

        // Multi-frame ICO picks the highest-resolution frame (PNG passthrough).
        let small = make_dib_icon_frame(2, 2, 32, false);
        let ico = make_ico_bytes(&[(2, 2, 32, small), (0, 0, 32, png.clone())]);
        let extracted = extract_ico_png(&ico).expect("extract ico");
        assert_eq!(extracted, png);

        // Real Koma app icon in the repo.
        let real_ico_path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("src-tauri")
            .join("icons")
            .join("icon.ico");
        if real_ico_path.is_file() {
            let (mime, real_png) = extract_icon_asset(&real_ico_path).expect("real icon.ico");
            assert_eq!(mime, "image/png");
            assert!(real_png.starts_with(&PNG_MAGIC));
        }
    }

    #[test]
    fn extracts_pe32_and_pe32_plus_exe_icons_and_rejects_missing_resources() {
        let small = make_dib_icon_frame(2, 2, 24, false);
        let big_png = encode_rgba_png(
            3,
            3,
            &[
                10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 10, 20, 30, 255, 40, 50, 60,
                255, 70, 80, 90, 255, 10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255,
            ],
        )
        .unwrap();

        let dir = TempDir::new().unwrap();
        for (name, is_plus) in [("app32.exe", false), ("app64.exe", true)] {
            let path = dir.path().join(name);
            let pe = make_synthetic_pe(
                is_plus,
                &[(2, 2, 24, small.clone()), (0, 0, 32, big_png.clone())],
            );
            fs::write(&path, pe).unwrap();
            let (mime, extracted) = extract_icon_asset(&path).expect("extract pe exe");
            assert_eq!(mime, "image/png");
            assert_eq!(
                extracted, big_png,
                "should pick highest-res frame for {name}"
            );
        }

        let bad_exe = dir.path().join("corrupt.exe");
        fs::write(&bad_exe, b"not a pe file").unwrap();
        assert!(extract_icon_asset(&bad_exe).is_err());
    }

    #[test]
    fn imports_discovers_caches_and_cleans_up_project_and_subproject_icons() {
        let temp = TempDir::new().unwrap();
        let proj_dir = temp.path().join("MyProject");
        let ext_dir = temp.path().join("ExternalApp");
        fs::create_dir_all(&ext_dir).unwrap();
        let engine = Engine::open_in_memory().unwrap();
        let proj = engine.init_project(&proj_dir, "MyProject", "MYP").unwrap();

        let sub_dir = proj_dir.join("apps").join("mobile");
        fs::create_dir_all(&sub_dir).unwrap();
        let svg_icon = sub_dir.join("logo.svg");
        fs::write(
            &svg_icon,
            r#"<svg xmlns="http://www.w3.org/2000/svg"></svg>"#,
        )
        .unwrap();

        // Noise files that discovery must ignore.
        fs::write(
            proj_dir.join("screenshot.png"),
            encode_rgba_png(1, 1, &[0, 0, 0, 255]).unwrap(),
        )
        .unwrap();
        fs::write(proj_dir.join("broken.exe"), b"MZ-invalid").unwrap();
        fs::create_dir_all(proj_dir.join("node_modules")).unwrap();
        fs::write(
            proj_dir.join("node_modules").join("icon.svg"),
            r#"<svg xmlns="http://www.w3.org/2000/svg"></svg>"#,
        )
        .unwrap();

        // External ICO imported into .tasks/icons/.
        let ext_ico = ext_dir.join("game.ico");
        fs::write(
            &ext_ico,
            make_ico_bytes(&[(2, 2, 32, make_dib_icon_frame(2, 2, 32, false))]),
        )
        .unwrap();

        // Discover scoped to subproject folder finds logo.svg, skips node_modules and noise.
        let found = engine
            .discover_project_icons(&proj.uid, Some("apps/mobile"))
            .expect("discover");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].relative_path, "apps/mobile/logo.svg");
        assert!(found[0].data_url.starts_with("data:image/svg+xml;base64,"));

        // Importing an inside file references it in place.
        let in_place = engine
            .import_project_icon(&proj.uid, None, &svg_icon.to_string_lossy())
            .expect("in place");
        assert!(!in_place.imported);
        assert_eq!(in_place.icon, "file:apps/mobile/logo.svg");

        // Importing an external file writes a PNG into managed icon storage.
        let imported = engine
            .import_project_icon(&proj.uid, Some("mobile"), &ext_ico.to_string_lossy())
            .expect("external import");
        assert!(imported.imported);
        assert!(
            imported
                .relative_path
                .starts_with(".koma-data/icons/subproject-mobile-")
        );
        assert!(imported.relative_path.ends_with(".png"));
        assert!(proj_dir.join(&imported.relative_path).is_file());

        // Save config referencing the imported subproject icon, then clear it -> orphan cleaned up.
        let mut cfg = proj.config.clone();
        cfg.subprojects.push(SubprojectDef {
            id: "mobile".to_string(),
            name: "Mobile".to_string(),
            folder: Some("apps/mobile".to_string()),
            description: None,
            icon: Some(imported.icon.clone()),
            archived: false,
        });
        engine
            .update_project_config(&proj.uid, cfg.clone())
            .unwrap();
        assert!(proj_dir.join(&imported.relative_path).is_file());

        let resolved = engine
            .resolve_project_file_icon(&proj.uid, &imported.icon)
            .expect("resolve");
        assert!(resolved.exists);
        assert!(
            resolved
                .data_url
                .unwrap()
                .starts_with("data:image/png;base64,")
        );

        // Missing file returns clean fallback.
        let missing = engine
            .resolve_project_file_icon(&proj.uid, "file:does-not-exist.ico")
            .expect("missing");
        assert!(!missing.exists);
        assert!(missing.data_url.is_none());

        // Clearing icon deletes the orphaned managed icon file and empty folder.
        cfg.subprojects[0].icon = None;
        engine.update_project_config(&proj.uid, cfg).unwrap();
        assert!(!proj_dir.join(&imported.relative_path).exists());
        assert!(!proj_dir.join(".koma-data").join("icons").exists());
    }

    #[test]
    fn discover_sorts_svg_first_and_raster_by_size_descending_with_dimensions() {
        let temp = TempDir::new().unwrap();
        let proj_dir = temp.path().join("IconSort");
        let engine = Engine::open_in_memory().unwrap();
        let proj = engine.init_project(&proj_dir, "IconSort", "ICS").unwrap();

        let icons_dir = proj_dir.join("icons");
        fs::create_dir_all(&icons_dir).unwrap();
        fs::write(
            icons_dir.join("logo.svg"),
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"></svg>"#,
        )
        .unwrap();
        fs::write(
            icons_dir.join("app.ico"),
            make_ico_bytes(&[(4, 4, 32, make_dib_icon_frame(4, 4, 32, false))]),
        )
        .unwrap();

        let make_png = |w: u32, h: u32| {
            let pixels = [10, 20, 30, 255].repeat((w * h) as usize);
            encode_rgba_png(w, h, &pixels).unwrap()
        };
        fs::write(icons_dir.join("small.png"), make_png(16, 16)).unwrap();
        fs::write(icons_dir.join("large.png"), make_png(128, 128)).unwrap();
        fs::write(icons_dir.join("medium.png"), make_png(32, 32)).unwrap();

        let found = engine
            .discover_project_icons(&proj.uid, None)
            .expect("discover");
        let names: Vec<&str> = found.iter().map(|c| c.file_name.as_str()).collect();
        assert_eq!(
            names,
            vec![
                "logo.svg",
                "app.ico",
                "large.png",
                "medium.png",
                "small.png"
            ]
        );

        assert_eq!((found[0].width, found[0].height), (None, None));
        assert_eq!((found[1].width, found[1].height), (Some(4), Some(4)));
        assert_eq!((found[2].width, found[2].height), (Some(128), Some(128)));
        assert_eq!((found[3].width, found[3].height), (Some(32), Some(32)));
        assert_eq!((found[4].width, found[4].height), (Some(16), Some(16)));
    }

    #[test]
    fn a_project_folder_icon_follows_the_folder_and_may_be_outside_it() {
        let temp = TempDir::new().unwrap();
        let root = temp.path().join("App");
        let engine = Engine::open_in_memory().unwrap();
        let project = engine.init_project(&root, "App", "APP").unwrap();
        let icon = || engine.project_folder_icon(&project.uid).unwrap();
        assert_eq!(icon(), None);

        let png = |color: u8| encode_rgba_png(2, 2, &[color, 0, 0, 255].repeat(4)).unwrap();
        fs::write(root.join("mine.png"), png(10)).unwrap();
        fs::write(temp.path().join("shared.png"), png(20)).unwrap();
        let set_icon = |target: &str| {
            let ini = format!("[.ShellClassInfo]\r\nIconResource={target},0\r\n");
            fs::write(root.join("desktop.ini"), ini).unwrap();
        };
        set_icon("mine.png");
        assert_eq!(icon(), Some(format_data_url("image/png", &png(10))));

        set_icon(&temp.path().join("shared.png").to_string_lossy());
        assert_eq!(icon(), Some(format_data_url("image/png", &png(20))));

        // An icon file that is gone or unreadable leaves the default one.
        set_icon("gone.ico");
        assert_eq!(icon(), None);
        fs::write(root.join("broken.ico"), "not an icon").unwrap();
        set_icon("broken.ico");
        assert_eq!(icon(), None);
        assert_eq!(
            engine.require_project(&project.uid).unwrap().config.icon,
            None
        );
    }
}
