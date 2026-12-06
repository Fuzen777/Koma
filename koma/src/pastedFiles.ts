import type { AddTaskFileInput } from "./bindings/AddTaskFileInput"

/**
 * A file waiting to be attached to a task: a pasted one (saved as a copy in the task's own
 * folder) or a linked project file (`path`).
 */
export interface PendingTaskFile {
  key: string
  name: string
  input: AddTaskFileInput
}

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/bmp": "bmp",
}

/** A name for a pasted file: its own name, or `Screenshot 2026-12-06 132501.png` for an image. */
export function pastedFileName(file: { name: string; type: string }, now: Date): string {
  const generic = !file.name || /^image\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)
  if (!generic) {
    return file.name
  }
  const pad = (value: number) => String(value).padStart(2, "0")
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
    now.getHours(),
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `Screenshot ${stamp}.${IMAGE_EXTENSIONS[file.type] ?? "png"}`
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

/** Turns pasted files into pending attachments. */
export async function pendingFromFiles(files: ReadonlyArray<File>): Promise<PendingTaskFile[]> {
  const now = new Date()
  return Promise.all(
    files.map(async (file, index) => {
      const name = pastedFileName(file, now)
      return {
        key: `${now.getTime()}-${index}-${name}`,
        name,
        input: { new_file: name, content_base64: await toBase64(file) },
      }
    }),
  )
}

/** The files carried by a paste (a screenshot, or files copied in Explorer). */
export function filesFromPaste(data: DataTransfer | null): File[] {
  return data ? Array.from(data.files) : []
}

/** Reads images from the clipboard, for a Paste button (files copied in Explorer need Ctrl+V). */
export async function readClipboardImages(): Promise<File[]> {
  if (!navigator.clipboard?.read) {
    return []
  }
  const items = await navigator.clipboard.read()
  const files: File[] = []
  for (const item of items) {
    const type = item.types.find((candidate) => candidate.startsWith("image/"))
    if (type) {
      const blob = await item.getType(type)
      files.push(new File([blob], "", { type }))
    }
  }
  return files
}
