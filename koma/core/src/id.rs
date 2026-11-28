//! Task ID validation, formatting, parsing, and `@ID-###` mention extraction/rewriting.

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;

use crate::error::{KomaError, KomaResult};

static PREFIX_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9]+$").expect("valid prefix regex"));
static ID_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^([A-Za-z0-9]+)-(\d+)$").expect("valid id regex"));
static MENTION_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"@([A-Za-z0-9]+-\d+)").expect("valid mention regex"));

/// Validates a project ID prefix (`[A-Za-z0-9]+`, non-empty).
pub fn validate_prefix(prefix: &str) -> KomaResult<()> {
    let trimmed = prefix.trim();
    if trimmed.is_empty() || !PREFIX_RE.is_match(trimmed) {
        return Err(KomaError::Validation(format!(
            "Project prefix '{prefix}' must contain only ASCII letters and digits"
        )));
    }
    Ok(())
}

/// Formats a sequential task ID with at least 3 zero-padded digits (`KOTO-001`, `KOTO-1000`).
pub fn format_id(prefix: &str, number: u32) -> KomaResult<String> {
    validate_prefix(prefix)?;
    if number == 0 {
        return Err(KomaError::Validation(
            "Task number must be at least 1".to_string(),
        ));
    }
    Ok(format!("{}-{number:03}", prefix.trim()))
}

/// Parses `<PREFIX>-<NUMBER>` into `(prefix, number)`, rejecting zero or malformed IDs.
pub fn parse_id(input: &str) -> KomaResult<(String, u32)> {
    let trimmed = input.trim();
    let captures = ID_RE
        .captures(trimmed)
        .ok_or_else(|| KomaError::Validation(format!("Invalid task ID '{input}'")))?;
    let prefix = captures[1].to_string();
    let number: u32 = captures[2]
        .parse()
        .map_err(|_| KomaError::Validation(format!("Task ID number out of range in '{input}'")))?;
    if number == 0 {
        return Err(KomaError::Validation(format!(
            "Task ID number must be at least 1 in '{input}'"
        )));
    }
    Ok((prefix, number))
}

/// Normalizes an ID for case-insensitive, zero-padding-tolerant lookups (`KOTO-001` -> `koto-1`).
pub fn normalize_lookup_key(input: &str) -> KomaResult<String> {
    let (prefix, number) = parse_id(input)?;
    Ok(format!("{}-{number}", prefix.to_ascii_lowercase()))
}

/// Splits Markdown text into `(byte_start, byte_end, is_code)` spans, isolating fenced blocks and inline code.
fn split_code_spans(text: &str) -> Vec<(usize, usize, bool)> {
    let mut spans = Vec::new();
    let mut offset = 0;
    let mut active_fence: Option<(char, usize)> = None;

    for chunk in text.split_inclusive('\n') {
        let line_start = offset;
        let line_end = offset + chunk.len();
        offset = line_end;

        let line = chunk.trim_end_matches(['\r', '\n']);
        let trimmed = line.trim_start();

        if let Some((fence_char, fence_len)) = active_fence {
            spans.push((line_start, line_end, true));
            let closing_len = trimmed.chars().take_while(|&c| c == fence_char).count();
            if closing_len >= fence_len && trimmed[closing_len..].trim().is_empty() {
                active_fence = None;
            }
            continue;
        }

        if let Some(fence) = parse_opening_fence(trimmed) {
            active_fence = Some(fence);
            spans.push((line_start, line_end, true));
            continue;
        }

        split_inline_code_line(text, line_start, line_end, &mut spans);
    }

    spans
}

fn parse_opening_fence(trimmed_line: &str) -> Option<(char, usize)> {
    let first = trimmed_line.chars().next()?;
    if first != '`' && first != '~' {
        return None;
    }
    let count = trimmed_line.chars().take_while(|&c| c == first).count();
    if count < 3 {
        return None;
    }
    // Backtick fences cannot contain backticks in the info string.
    if first == '`' && trimmed_line[count..].contains('`') {
        return None;
    }
    Some((first, count))
}

fn split_inline_code_line(
    text: &str,
    line_start: usize,
    line_end: usize,
    out: &mut Vec<(usize, usize, bool)>,
) {
    let line = &text[line_start..line_end];
    let bytes = line.as_bytes();
    let mut cursor = 0;
    let mut plain_start = 0;

    while cursor < bytes.len() {
        if bytes[cursor] != b'`' {
            cursor += 1;
            continue;
        }

        let open_start = cursor;
        let mut tick_len = 0;
        while cursor < bytes.len() && bytes[cursor] == b'`' {
            tick_len += 1;
            cursor += 1;
        }

        if let Some(close_end) = find_closing_backticks(bytes, cursor, tick_len) {
            if plain_start < open_start {
                out.push((line_start + plain_start, line_start + open_start, false));
            }
            out.push((line_start + open_start, line_start + close_end, true));
            cursor = close_end;
            plain_start = close_end;
        }
    }

    if plain_start < bytes.len() {
        out.push((line_start + plain_start, line_end, false));
    }
}

fn find_closing_backticks(bytes: &[u8], mut idx: usize, expected_len: usize) -> Option<usize> {
    while idx < bytes.len() {
        if bytes[idx] != b'`' {
            idx += 1;
            continue;
        }
        let mut run = 0;
        while idx < bytes.len() && bytes[idx] == b'`' {
            run += 1;
            idx += 1;
        }
        if run == expected_len {
            return Some(idx);
        }
    }
    None
}

fn has_valid_mention_boundaries(text: &str, at_pos: usize, match_end: usize) -> bool {
    if let Some(prev) = text[..at_pos].chars().next_back()
        && (prev.is_ascii_alphanumeric() || matches!(prev, '_' | '.' | '+' | '-'))
    {
        return false;
    }
    if let Some(next) = text[match_end..].chars().next()
        && (next.is_ascii_alphanumeric() || matches!(next, '_' | '-'))
    {
        return false;
    }
    true
}

fn collect_mention_matches(text: &str) -> Vec<(usize, usize, String)> {
    let mut matches = Vec::new();
    for (span_start, span_end, is_code) in split_code_spans(text) {
        if is_code {
            continue;
        }
        let segment = &text[span_start..span_end];
        for cap in MENTION_RE.captures_iter(segment) {
            let full = cap.get(0).expect("full mention capture");
            let id_group = cap.get(1).expect("id group capture");
            let abs_start = span_start + full.start();
            let abs_end = span_start + full.end();
            if has_valid_mention_boundaries(text, abs_start, abs_end)
                && parse_id(id_group.as_str()).is_ok()
            {
                matches.push((abs_start, abs_end, id_group.as_str().to_string()));
            }
        }
    }
    matches
}

/// Extracts `@ID-###` task mentions outside inline/fenced code and email addresses, deduplicated in order.
pub fn extract_mentions(text: &str) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut ordered = Vec::new();
    for (_, _, id) in collect_mention_matches(text) {
        if let Ok(key) = normalize_lookup_key(&id)
            && seen.insert(key)
        {
            ordered.push(id);
        }
    }
    ordered
}

/// Rewrites `@old_id` mentions outside code spans/fences to `@new_id`, returning `(updated, changed)`.
pub fn rewrite_mentions(text: &str, old_id: &str, new_id: &str) -> KomaResult<(String, bool)> {
    let old_key = normalize_lookup_key(old_id)?;
    parse_id(new_id)?;

    let matches = collect_mention_matches(text);
    let mut out = String::with_capacity(text.len());
    let mut last = 0;
    let mut changed = false;

    for (abs_start, abs_end, found_id) in matches {
        if normalize_lookup_key(&found_id).ok().as_deref() == Some(old_key.as_str()) {
            out.push_str(&text[last..abs_start]);
            out.push('@');
            out.push_str(new_id.trim());
            last = abs_end;
            changed = true;
        }
    }

    if !changed {
        return Ok((text.to_string(), false));
    }
    out.push_str(&text[last..]);
    Ok((out, true))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_and_parses_linear_ids_past_999() {
        assert_eq!(format_id("KOTO", 1).unwrap(), "KOTO-001");
        assert_eq!(format_id("Mod", 7).unwrap(), "Mod-007");
        assert_eq!(format_id("KOTO", 1000).unwrap(), "KOTO-1000");

        assert_eq!(parse_id("KOTO-014").unwrap(), ("KOTO".to_string(), 14));
        assert_eq!(parse_id("Mod-1000").unwrap(), ("Mod".to_string(), 1000));
        assert!(parse_id("KOTO-0").is_err());
        assert!(parse_id("bad_prefix-1").is_err());
        assert!(format_id("KOTO", 0).is_err());
        assert!(validate_prefix("KOTO-1").is_err());
    }

    #[test]
    fn normalizes_lookup_keys_across_case_and_padding() {
        assert_eq!(normalize_lookup_key("KOTO-001").unwrap(), "koto-1");
        assert_eq!(normalize_lookup_key("koto-1").unwrap(), "koto-1");
        assert_eq!(normalize_lookup_key("Mod-0042").unwrap(), "mod-42");
    }

    #[test]
    fn extract_mentions_ignores_code_blocks_inline_code_and_emails() {
        let md = "See @KOTO-001 and (@Tsun-12), duplicate @koto-001.\n\
                  Email user@KOTO-999 or inline `@KOTO-002` and ``@KOTO-003``.\n\
                  Ignore @KOTO-004abc and @KOTO-005-2.\n\
                  ```md\n\
                  Inside fence @KOTO-006\n\
                  ```\n\
                  After fence @Mod-007.";
        assert_eq!(extract_mentions(md), vec!["KOTO-001", "Tsun-12", "Mod-007"]);
    }

    #[test]
    fn rewrite_mentions_updates_prose_and_preserves_code() {
        let md = "Blocked by @koto-1 and @KOTO-001.\nKeep `@KOTO-001` and:\n```\n@KOTO-001\n```\nDone with @KOTO-002.";
        let (updated, changed) = rewrite_mentions(md, "KOTO-001", "TSUN-042").unwrap();
        assert!(changed);
        assert_eq!(
            updated,
            "Blocked by @TSUN-042 and @TSUN-042.\nKeep `@KOTO-001` and:\n```\n@KOTO-001\n```\nDone with @KOTO-002."
        );

        let (unchanged, did_change) = rewrite_mentions(md, "KOTO-999", "TSUN-042").unwrap();
        assert!(!did_change);
        assert_eq!(unchanged, md);
    }
}
