import { describe, expect, it } from "vitest"
import { parseChangelog } from "@fuzen/ui/core"
import { evaluateWhatsNewStartup, hasUnseenWhatsNew } from "./whatsNew"

const SAMPLE = parseChangelog(`# Changelog

## 0.1.117 - 2026-12-20

### Features

- **What's New Dialog** - Shows changes after an update.

## 0.1.116 - 2026-12-20

### Features

- Added comment file attachments.

## 0.1.115 - 2026-12-20

### Features

- Added Delete Subproject dialog.

## 0.1.114 - 2026-12-20

### Improvements

- Streamlined bundled skill.

## 0.1.113 - 2026-12-19

### Features

- Added batch subproject management.
`)

describe("evaluateWhatsNewStartup", () => {
  it("seeds silently on a fresh install without opening modal or toast", () => {
    expect(
      evaluateWhatsNewStartup({
        currentVersion: "0.1.117",
        seenVersion: "",
        lastRunVersion: "",
        autoOpen: true,
        releases: SAMPLE,
      }),
    ).toEqual({ action: "seed-only" })
  })

  it("detects upgrade from pre-tracking install via last_run_version", () => {
    const decision = evaluateWhatsNewStartup({
      currentVersion: "0.1.117",
      seenVersion: "",
      lastRunVersion: "0.1.116",
      autoOpen: true,
      releases: SAMPLE,
    })
    expect(decision.action).toBe("open-modal")
    if (decision.action === "open-modal") {
      expect(decision.previousVersion).toBe("0.1.116")
      expect(decision.releases.map((r) => r.version)).toEqual(["0.1.117"])
    }
  })

  it("collects every release across a multi-patch jump newest-first", () => {
    const decision = evaluateWhatsNewStartup({
      currentVersion: "0.1.117",
      seenVersion: "0.1.113",
      lastRunVersion: "0.1.113",
      autoOpen: true,
      releases: SAMPLE,
    })
    expect(decision.action).toBe("open-modal")
    if (decision.action === "open-modal") {
      expect(decision.previousVersion).toBe("0.1.113")
      expect(decision.releases.map((r) => r.version)).toEqual([
        "0.1.117",
        "0.1.116",
        "0.1.115",
        "0.1.114",
      ])
    }
  })

  it("falls back to quiet toast when auto-open is disabled", () => {
    const decision = evaluateWhatsNewStartup({
      currentVersion: "0.1.117",
      seenVersion: "0.1.116",
      lastRunVersion: "0.1.116",
      autoOpen: false,
      releases: SAMPLE,
    })
    expect(decision.action).toBe("show-toast")
    if (decision.action === "show-toast") {
      expect(decision.previousVersion).toBe("0.1.116")
      expect(decision.releases.map((r) => r.version)).toEqual(["0.1.117"])
    }
  })

  it("returns none when current version is already seen", () => {
    expect(
      evaluateWhatsNewStartup({
        currentVersion: "0.1.117",
        seenVersion: "0.1.117",
        lastRunVersion: "0.1.117",
        autoOpen: true,
        releases: SAMPLE,
      }),
    ).toEqual({ action: "none" })
  })

  it("never opens an empty modal for an unlisted version", () => {
    expect(
      evaluateWhatsNewStartup({
        currentVersion: "0.1.199",
        seenVersion: "0.1.117",
        lastRunVersion: "0.1.117",
        autoOpen: true,
        releases: [SAMPLE[4]],
      }),
    ).toEqual({ action: "seed-only" })
  })

  it("computes unseen badge accurately", () => {
    expect(
      hasUnseenWhatsNew({
        currentVersion: "0.1.117",
        seenVersion: "0.1.116",
        lastRunVersion: "0.1.116",
        releases: SAMPLE,
      }),
    ).toBe(true)
    expect(
      hasUnseenWhatsNew({
        currentVersion: "0.1.117",
        seenVersion: "0.1.117",
        lastRunVersion: "0.1.117",
        releases: SAMPLE,
      }),
    ).toBe(false)
  })
})
