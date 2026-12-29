import { expect, it } from "vitest"
import type { GitStatus } from "./bindings/GitStatus"
import { canPull, canPush, hasDiverged, syncableRepositories } from "./gitSync"

const status = (ahead: number, behind: number, upstream: string | null = "origin/main"): GitStatus => ({
  branch: "main",
  upstream,
  has_remote: true,
  uncommitted: 0,
  ahead,
  behind,
})

it("offers a pull or a push only when it can go straight through", () => {
  expect([canPull(status(0, 2)), canPush(status(0, 2))]).toEqual([true, false])
  expect([canPull(status(2, 0)), canPush(status(2, 0))]).toEqual([false, true])
  expect([canPull(status(1, 1)), canPush(status(1, 1))]).toEqual([false, false])
  expect(hasDiverged(status(1, 1))).toBe(true)
  expect(canPush(status(1, 0, null))).toBe(false)
})

it("syncs only repositories whose branch follows a remote one", () => {
  const repositories = [
    { root: "a", project_uids: ["1"], status: status(0, 0) },
    { root: "b", project_uids: ["2"], status: status(0, 0, null) },
  ]
  expect(syncableRepositories(repositories).map((entry) => entry.root)).toEqual(["a"])
})
