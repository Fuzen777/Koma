import { describe, expect, it } from "vitest"
import { standInAppMeta } from "./standIns"
import { strings } from "./strings"

describe("Phase 0 scaffold", () => {
  it("exposes Koma strings and stand-in metadata", () => {
    expect(strings.appName).toBe("Koma")
    expect(standInAppMeta()).toEqual({
      name: "Koma",
      version: "0.1.4",
      dataFolder: "",
      installStatus: "installed",
      dataLocation: "appdata",
      otherDataFolder: "",
      canUseLocalData: false,
      readOnlyReason: null,
    })
  })
})
