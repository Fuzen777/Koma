import { describe, expect, it } from "vitest"
import { LUCIDE_ICONS } from "./projectIcons"
import { iconFromSubprojectName } from "./subprojectIcons"

describe("iconFromSubprojectName", () => {
  it("matches whole words however the name is written, the most telling word first", () => {
    for (const name of ["Phone App", "phone-app", "PhoneApp", "App for Phone"]) {
      expect(iconFromSubprojectName(name)).toBe("Smartphone")
    }
    expect(iconFromSubprojectName("Desktop App")).toBe("Monitor")
    expect(iconFromSubprojectName("App")).toBe("AppWindow")
  })

  it("ignores words that only contain a keyword", () => {
    expect(iconFromSubprojectName("Microphone Happiness")).toBeNull()
    expect(iconFromSubprojectName("")).toBeNull()
  })

  it("only names icons Lucide has", () => {
    const names = [
      "phone tablet watch tv plugin game cli api server db web bot design library music video",
      "image docs translation test release installer build backup security notification cloud",
      "search calendar stats engine settings tools desktop app",
    ]
      .join(" ")
      .split(" ")
    for (const name of names) {
      const icon = iconFromSubprojectName(name)
      expect(icon, name).not.toBeNull()
      expect(LUCIDE_ICONS[icon ?? ""], name).toBeDefined()
    }
  })
})
