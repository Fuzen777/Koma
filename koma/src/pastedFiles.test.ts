import { describe, expect, it } from "vitest"
import { pastedFileName } from "./pastedFiles"

describe("pasted file names", () => {
  const now = new Date(2026, 11, 6, 13, 25, 1)

  it("keeps a real file name and names screenshots by date", () => {
    expect(pastedFileName({ name: "log.txt", type: "text/plain" }, now)).toBe("log.txt")
    expect(pastedFileName({ name: "image.png", type: "image/png" }, now)).toBe(
      "Screenshot 2026-12-06 132501.png",
    )
    expect(pastedFileName({ name: "", type: "image/jpeg" }, now)).toBe(
      "Screenshot 2026-12-06 132501.jpg",
    )
  })
})
