import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { formatApiError, gitAction } from "./api"
import type { GitAction } from "./bindings/GitAction"
import type { GitRepository } from "./bindings/GitRepository"
import type { GitStatus } from "./bindings/GitStatus"
import { queryKeys, useGitRepositories, useIsDevBuild } from "./queries"

/** Reopening the page sooner than this doesn't contact every remote again. */
const RECHECK_AFTER_MS = 60_000
let lastCheckedAt = 0

export function canPull(status: GitStatus): boolean {
  return status.upstream !== null && status.behind > 0 && status.ahead === 0
}

export function canPush(status: GitStatus): boolean {
  return status.upstream !== null && status.ahead > 0 && status.behind === 0
}

export function hasDiverged(status: GitStatus): boolean {
  return status.ahead > 0 && status.behind > 0
}

/** Repositories Sync All looks at: those whose branch follows a remote one. */
export function syncableRepositories(
  repositories: ReadonlyArray<GitRepository>,
): GitRepository[] {
  return repositories.filter((repository) => repository.status.upstream !== null)
}

export interface GitSyncState {
  repositoryOf: (projectUid: string) => GitRepository | undefined
  /** The action running in a repository, by its root. */
  running: Readonly<Record<string, GitAction>>
  /** What stopped the last action in a repository, by its root. */
  problems: Readonly<Record<string, string>>
  syncable: GitRepository[]
  isBusy: boolean
  /** Koma Dev only reads: its boards are copies outside any repository. */
  canAct: boolean
  run: (repository: GitRepository, action: GitAction) => Promise<boolean>
  /** Runs an action in several repositories at once and says how many it went through in. */
  runAll: (repositories: ReadonlyArray<GitRepository>, action: GitAction) => Promise<number>
}

/** Git state of the projects' repositories, checked against their remotes when a page opens. */
export function useGitSync(): GitSyncState {
  const { data: repositories } = useGitRepositories()
  const { data: isDevBuild } = useIsDevBuild()
  const queryClient = useQueryClient()
  const [running, setRunning] = useState<Record<string, GitAction>>({})
  const [problems, setProblems] = useState<Record<string, string>>({})
  const canAct = isDevBuild === false

  const run = useCallback(
    async (repository: GitRepository, action: GitAction) => {
      const { root } = repository
      const without = <T,>(record: Record<string, T>) => {
        const { [root]: _removed, ...others } = record
        return others
      }
      setRunning((previous) => ({ ...previous, [root]: action }))
      setProblems(without)
      try {
        const status = await gitAction(repository.project_uids[0], action)
        queryClient.setQueryData<GitRepository[]>(queryKeys.gitRepositories, (current) =>
          current?.map((entry) => (entry.root === root ? { ...entry, status } : entry)),
        )
        return true
      } catch (error) {
        setProblems((previous) => ({ ...previous, [root]: formatApiError(error) }))
        // A fetch before the failure may have moved the counts.
        void queryClient.invalidateQueries({ queryKey: queryKeys.gitRepositories })
        return false
      } finally {
        setRunning(without)
      }
    },
    [queryClient],
  )

  const runAll = useCallback(
    async (targets: ReadonlyArray<GitRepository>, action: GitAction) => {
      const results = await Promise.all(targets.map((repository) => run(repository, action)))
      return results.filter(Boolean).length
    },
    [run],
  )

  const checkedRef = useRef(false)
  useEffect(() => {
    if (!canAct || !repositories || checkedRef.current) {
      return
    }
    checkedRef.current = true
    if (Date.now() - lastCheckedAt < RECHECK_AFTER_MS) {
      return
    }
    lastCheckedAt = Date.now()
    const timer = window.setTimeout(
      () => void runAll(repositories.filter((entry) => entry.status.has_remote), "fetch"),
      0,
    )
    return () => window.clearTimeout(timer)
  }, [canAct, repositories, runAll])

  const byProject = useMemo(
    () =>
      new Map(
        (repositories ?? []).flatMap((repository) =>
          repository.project_uids.map((uid) => [uid, repository] as const),
        ),
      ),
    [repositories],
  )

  return {
    repositoryOf: (projectUid) => byProject.get(projectUid),
    running,
    problems,
    syncable: syncableRepositories(repositories ?? []),
    isBusy: Object.keys(running).length > 0,
    canAct,
    run,
    runAll,
  }
}
