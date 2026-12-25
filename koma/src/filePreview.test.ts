import { describe, expect, it } from "vitest"
import type { ResolvedTaskFile } from "./bindings/ResolvedTaskFile"
import { formatFileSize, getPreviewableFiles, isPreviewableFilePath } from "./filePreview"

function makeFile(path: string, exists = true, comment_id?: string): ResolvedTaskFile {
  return {
    path,
    title: null,
    comment_id,
    absolute_path: `C:/Projects/Koma/${path}`,
    exists,
  }
}

describe("isPreviewableFilePath", () => {
  it("accepts images, markdown, pdf, html, code, and extensionless files", () => {
    expect(isPreviewableFilePath("shots/ui.PNG")).toBe(true)
    expect(isPreviewableFilePath("assets/icon.svg")).toBe(true)
    expect(isPreviewableFilePath("docs/spec.markdown")).toBe(true)
    expect(isPreviewableFilePath("docs/notes.md")).toBe(true)
    expect(isPreviewableFilePath("src/main.rs")).toBe(true)
    expect(isPreviewableFilePath("docs/report.pdf")).toBe(true)
    expect(isPreviewableFilePath("mock/index.html")).toBe(true)
    expect(isPreviewableFilePath("mock/card.HTM")).toBe(true)
    expect(isPreviewableFilePath("Makefile")).toBe(true)
    expect(isPreviewableFilePath("LICENSE")).toBe(true)
    expect(isPreviewableFilePath("notes/custom.xyz")).toBe(true)
  })

  it("rejects known binary archives, executables, media, and office files", () => {
    expect(isPreviewableFilePath("dist/app.exe")).toBe(false)
    expect(isPreviewableFilePath("backup/archive.ZIP")).toBe(false)
    expect(isPreviewableFilePath("bundle/data.7z")).toBe(false)
    expect(isPreviewableFilePath("lib/native.dll")).toBe(false)
    expect(isPreviewableFilePath("media/demo.mp4")).toBe(false)
    expect(isPreviewableFilePath("media/sound.wav")).toBe(false)
    expect(isPreviewableFilePath("docs/deck.pptx")).toBe(false)
    expect(isPreviewableFilePath("docs/sheet.xlsx")).toBe(false)
    expect(isPreviewableFilePath("db/store.sqlite3")).toBe(false)
    expect(isPreviewableFilePath("raw/blob.bin")).toBe(false)
  })
})

describe("getPreviewableFiles", () => {
  it("excludes missing and binary files and deduplicates case-insensitively", () => {
    const files = [
      makeFile("docs/spec.md", true),
      makeFile("docs/SPEC.md", true, "c-1"),
      makeFile("docs/missing.md", false),
      makeFile("dist/setup.exe", true),
      makeFile("shots/ui.png", true, "c-2"),
    ]
    const result = getPreviewableFiles(files)
    expect(result.map((f) => f.path)).toEqual(["docs/spec.md", "shots/ui.png"])
  })
})

describe("formatFileSize", () => {
  it("formats bytes, kilobytes, megabytes, and gigabytes cleanly", () => {
    expect(formatFileSize(0)).toBe("0 B")
    expect(formatFileSize(512)).toBe("512 B")
    expect(formatFileSize(2048)).toBe("2.0 KB")
    expect(formatFileSize(42 * 1024)).toBe("42 KB")
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe("2.5 MB")
    expect(formatFileSize(14 * 1024 * 1024)).toBe("14 MB")
    expect(formatFileSize(1.5 * 1024 * 1024 * 1024)).toBe("1.5 GB")
  })
})
