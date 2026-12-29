import { expect, it } from "vitest"
import { hasCliMismatch, takeOutdatedSessionsNotice } from "./cliHealth"

const health = (cli_version: string | null, outdated_sessions = 0, app_version = "0.4.0") => ({
  app_version,
  cli_version,
  outdated_sessions,
})

it("reports a mismatch only when the command line's version is known and differs", () => {
  expect(hasCliMismatch(health("0.3.0"))).toBe(true)
  expect(hasCliMismatch(health("0.4.0"))).toBe(false)
  expect(hasCliMismatch(health(null))).toBe(false)
  expect(hasCliMismatch(undefined)).toBe(false)
})

it("mentions outdated sessions once per version", () => {
  const stored = new Map<string, string>()
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  }
  expect(takeOutdatedSessionsNotice(health("0.4.0"), storage)).toBe(false)
  expect(takeOutdatedSessionsNotice(health("0.4.0", 2), storage)).toBe(true)
  expect(takeOutdatedSessionsNotice(health("0.4.0", 3), storage)).toBe(false)
  expect(takeOutdatedSessionsNotice(health("0.5.0", 1, "0.5.0"), storage)).toBe(true)
})
