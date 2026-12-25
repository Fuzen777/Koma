import type { ResolvedTaskFile } from "./bindings/ResolvedTaskFile"

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "ico", "svg"])
const MARKDOWN_EXTENSIONS = new Set(["md", "markdown"])
const HTML_EXTENSIONS = new Set(["html", "htm"])
const PDF_EXTENSIONS = new Set(["pdf"])

const TEXT_EXTENSIONS = new Set([
  "txt",
  "log",
  "json",
  "jsonc",
  "toml",
  "yaml",
  "yml",
  "xml",
  "csv",
  "tsv",
  "ini",
  "cfg",
  "conf",
  "env",
  "rs",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "css",
  "scss",
  "sass",
  "less",
  "py",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "psm1",
  "cmd",
  "bat",
  "sql",
  "diff",
  "patch",
  "c",
  "h",
  "cpp",
  "hpp",
  "cc",
  "cs",
  "java",
  "kt",
  "kts",
  "go",
  "rb",
  "php",
  "swift",
  "lua",
  "r",
  "vue",
  "svelte",
  "graphql",
  "gql",
  "dockerfile",
  "gitignore",
  "editorconfig",
  "lock",
])

const KNOWN_BINARY_EXTENSIONS = new Set([
  "exe",
  "dll",
  "so",
  "dylib",
  "bin",
  "zip",
  "7z",
  "rar",
  "tar",
  "gz",
  "bz2",
  "xz",
  "zst",
  "msi",
  "msix",
  "dmg",
  "iso",
  "mp3",
  "wav",
  "flac",
  "ogg",
  "m4a",
  "mp4",
  "mkv",
  "webm",
  "avi",
  "mov",
  "wmv",
  "ttf",
  "otf",
  "woff",
  "woff2",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "odt",
  "ods",
  "odp",
  "db",
  "sqlite",
  "sqlite3",
  "class",
  "jar",
  "pyc",
  "wasm",
  "psd",
  "ai",
  "blend",
  "fbx",
  "obj",
  "pdb",
])

const KNOWN_TEXT_FILE_NAMES = new Set([
  "dockerfile",
  "makefile",
  "license",
  "readme",
  "changelog",
  "notice",
  "gitignore",
  "gitattributes",
  "editorconfig",
  ".env",
  ".gitignore",
  ".gitattributes",
  ".editorconfig",
])

export function fileNameFromPath(path: string): string {
  const normalized = path.replaceAll("\\", "/")
  return normalized.split("/").pop() ?? normalized
}

function extensionFromName(fileName: string): string {
  const dot = fileName.lastIndexOf(".")
  if (dot <= 0 || dot === fileName.length - 1) {
    return ""
  }
  return fileName.slice(dot + 1).toLowerCase()
}

/**
 * Determines whether clicking a linked file's title should open the in-app preview modal
 * rather than launching the OS default app directly.
 */
export function isPreviewableFilePath(path: string): boolean {
  const name = fileNameFromPath(path)
  const lower = name.toLowerCase()
  const ext = extensionFromName(lower)
  if (!ext) {
    return true
  }
  if (KNOWN_BINARY_EXTENSIONS.has(ext)) {
    return false
  }
  if (
    IMAGE_EXTENSIONS.has(ext) ||
    MARKDOWN_EXTENSIONS.has(ext) ||
    HTML_EXTENSIONS.has(ext) ||
    PDF_EXTENSIONS.has(ext) ||
    TEXT_EXTENSIONS.has(ext) ||
    KNOWN_TEXT_FILE_NAMES.has(lower)
  ) {
    return true
  }
  // Allow unknown small extensions to open the preview modal; the core reader sniffs for binary data.
  return true
}

/**
 * Filters linked task files to existing previewable files and deduplicates by path
 * (case-insensitive) so a file linked to both a task and a comment appears once when cycling.
 */
export function getPreviewableFiles(files: ReadonlyArray<ResolvedTaskFile>): ResolvedTaskFile[] {
  const seen = new Set<string>()
  const result: ResolvedTaskFile[] = []
  for (const file of files) {
    if (!file.exists || !isPreviewableFilePath(file.path)) {
      continue
    }
    const key = file.path.replaceAll("\\", "/").toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    result.push(file)
  }
  return result
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B"
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`
  }
  const kb = bytes / 1024
  if (kb < 1024) {
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`
  }
  const mb = kb / 1024
  if (mb < 1024) {
    return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
  }
  const gb = mb / 1024
  return `${gb.toFixed(1)} GB`
}

export function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }))
}
