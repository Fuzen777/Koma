import { useEffect, useState } from "react"
import { X } from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import { MCP_CONFIG_SNIPPET } from "../agentSetup"
import { ONBOARDING_STEPS, type OnboardingStep } from "../onboarding"
import {
  useAgentsMdPreview,
  useSaveSettings,
  useSettings,
  useWriteAgentsMd,
} from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { AppearanceControls } from "./AppearanceControls"
import { CliPathRow } from "./CliPathRow"
import { CommitTextInput } from "./CommitTextInput"
import { CopyableCodeBlock } from "./CopyableCodeBlock"
import { ProjectIcon } from "./ProjectIcon"
import { ProjectSourceActions } from "./ProjectSourceActions"

const secondaryButtonClass =
  "inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-input px-3 text-xs font-medium text-fg-secondary transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"

/** One project's AGENTS.md row: what Koma would do, the exact text, and the write action. */
function AgentsMdRow({ project }: { project: ProjectSummary }) {
  const { data: preview } = useAgentsMdPreview(project.uid)
  const writeAgentsMd = useWriteAgentsMd()
  const { pushToast } = useToast()
  const [showSection, setShowSection] = useState(false)
  const customLines = preview?.custom_lines ?? []
  const hasCustomLines = customLines.length > 0
  // Existing notes plus the lines the refresh would otherwise drop, editable before writing.
  const [notesDraft, setNotesDraft] = useState<string | null>(null)
  const suggestedNotes = [project.config.agent_notes?.trim(), ...customLines]
    .filter(Boolean)
    .join("\n")
  const notes = notesDraft ?? suggestedNotes

  const handleWrite = async () => {
    try {
      const result = await writeAgentsMd.mutateAsync({
        projectUid: project.uid,
        agentNotes: hasCustomLines ? notes : undefined,
      })
      setNotesDraft(null)
      setShowSection(false)
      pushToast({ tone: "success", title: strings.onboarding.writtenToastTitle, message: result.path })
    } catch (error) {
      pushToast({
        tone: "error",
        title: strings.onboarding.writeFailedTitle,
        message: formatApiError(error),
      })
    }
  }

  const upToDate = preview?.action === "unchanged"

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-line bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <ProjectIcon config={project.config} />
          <span className="truncate text-xs font-medium text-fg">{project.name}</span>
          {preview ? (
            <span className={`text-[11px] ${upToDate ? "text-success" : "text-fg-muted"}`}>
              {strings.onboarding.agentsMdActions[preview.action]}
            </span>
          ) : null}
        </span>
        {preview && !upToDate ? (
          <span className="flex items-center gap-1.5">
            <button
              type="button"
              aria-expanded={showSection}
              onClick={() => setShowSection((open) => !open)}
              className="h-7 rounded-lg px-2.5 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg"
            >
              {showSection ? strings.onboarding.hideSection : strings.onboarding.showSection}
            </button>
            {showSection ? (
              <button
                type="button"
                disabled={writeAgentsMd.isPending}
                onClick={() => void handleWrite()}
                className={secondaryButtonClass}
              >
                {hasCustomLines ? strings.onboarding.moveAndWrite : strings.onboarding.writeSection}
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
      {showSection && hasCustomLines ? (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-fg-secondary">{strings.agentNotes.heading}</span>
          <span className="text-[11px] text-fg-muted">{strings.onboarding.customLinesBody}</span>
          <textarea
            rows={Math.min(8, notes.split("\n").length + 1)}
            value={notes}
            onChange={(event) => setNotesDraft(event.target.value)}
            className="koma-scroll w-full resize-y rounded-lg border border-line bg-input p-2.5 font-mono text-[11px] leading-relaxed text-fg"
          />
        </label>
      ) : null}
      {showSection && preview ? (
        <div className="flex flex-col gap-1">
          <span className="font-mono text-[11px] break-all text-fg-muted">{preview.path}</span>
          <pre className="koma-scroll overflow-x-auto rounded-lg border border-line bg-card p-2.5 font-mono text-[11px] leading-relaxed text-fg-secondary">
            {preview.section}
          </pre>
        </div>
      ) : null}
    </li>
  )
}

/**
 * First-run setup in three skippable steps: add projects, agent setup, personalize. Reopened from
 * Settings at any time; it only writes when the user asks it to.
 */
export function OnboardingWizard({
  projects,
  initialStep = "projects",
  onClose,
}: {
  projects: ReadonlyArray<ProjectSummary>
  initialStep?: OnboardingStep
  onClose: () => void
}) {
  const [step, setStep] = useState<OnboardingStep>(initialStep)
  const { data: settings } = useSettings()
  const saveSettings = useSaveSettings()
  const { pushToast } = useToast()
  const stepIndex = ONBOARDING_STEPS.indexOf(step)
  const isLast = stepIndex === ONBOARDING_STEPS.length - 1

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  const goTo = (offset: 1 | -1) => {
    const next = ONBOARDING_STEPS[stepIndex + offset]
    if (next) {
      setStep(next)
    } else {
      onClose()
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-backdrop p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={strings.onboarding.title}
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-line-strong bg-bg shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-semibold text-fg">{strings.onboarding.title}</h2>
            <ol className="flex items-center gap-1">
              {ONBOARDING_STEPS.map((id, index) => (
                <li key={id}>
                  <button
                    type="button"
                    aria-current={id === step ? "step" : undefined}
                    onClick={() => setStep(id)}
                    className={`h-7 rounded-lg px-2.5 text-xs font-medium transition-colors ${
                      id === step
                        ? "bg-active text-fg"
                        : "text-fg-muted hover:bg-input hover:text-fg"
                    }`}
                  >
                    {index + 1}. {strings.onboarding.steps[id]}
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={strings.onboarding.close}
            title={strings.onboarding.close}
            className="flex size-7 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-input hover:text-fg"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        <div className="koma-scroll flex min-h-64 flex-col gap-4 overflow-y-auto p-5">
          {step === "projects" ? (
            <>
              <p className="text-sm text-fg-secondary">{strings.onboarding.projectsBody}</p>
              <ProjectSourceActions />
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-secondary">
                  {strings.onboarding.trackedCount} ({projects.length})
                </span>
                {projects.length === 0 ? (
                  <p className="text-xs text-fg-muted">{strings.onboarding.noProjectsYet}</p>
                ) : (
                  <ul className="flex flex-wrap gap-1.5">
                    {projects.map((project) => (
                      <li
                        key={project.uid}
                        title={project.path}
                        className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-line bg-input px-2.5 text-xs text-fg"
                      >
                        <ProjectIcon config={project.config} className="size-3.5" />
                        {project.name}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          ) : null}

          {step === "agents" ? (
            <>
              <p className="text-sm text-fg-secondary">{strings.onboarding.agentsBody}</p>
              {projects.length === 0 ? (
                <p className="text-xs text-fg-muted">{strings.onboarding.noProjectsYet}</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {projects.map((project) => (
                    <AgentsMdRow key={project.uid} project={project} />
                  ))}
                </ul>
              )}
              <CliPathRow />
              <p className="text-xs text-fg-muted">{strings.onboarding.mcpBody}</p>
              <CopyableCodeBlock
                title={strings.settings.mcpConfigHeading}
                content={MCP_CONFIG_SNIPPET}
              />
            </>
          ) : null}

          {step === "personalize" ? (
            <>
              <p className="text-sm text-fg-secondary">{strings.onboarding.personalizeBody}</p>
              {settings ? (
                <div className="flex flex-col gap-3 text-sm">
                  <AppearanceControls settings={settings} />
                  <label className="flex max-w-sm flex-col gap-1">
                    <span className="text-xs font-medium text-fg-secondary">
                      {strings.settings.commentAuthorNameLabel}
                    </span>
                    <CommitTextInput
                      value={settings.comment_author_name}
                      placeholder={strings.taskDrawer.authorHuman}
                      onCommit={(name) =>
                        saveSettings.mutate(
                          { ...settings, comment_author_name: name },
                          {
                            onError: (error) =>
                              pushToast({
                                tone: "error",
                                title: strings.settings.preferencesSaveFailedTitle,
                                message: formatApiError(error),
                              }),
                          },
                        )
                      }
                      className="h-8 rounded-lg border border-line bg-input px-2.5 text-xs text-fg placeholder:text-fg-muted"
                    />
                    <span className="text-[11px] text-fg-muted">
                      {strings.settings.commentAuthorNameHint}
                    </span>
                  </label>
                </div>
              ) : null}
            </>
          ) : null}
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => goTo(-1)}
            className="h-8 rounded-lg px-3 text-xs font-medium text-fg-secondary transition-colors hover:bg-input hover:text-fg disabled:opacity-40"
          >
            {strings.onboarding.back}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => goTo(1)}
              className="h-8 rounded-lg bg-accent-fill px-3.5 text-xs font-medium text-on-accent transition-colors hover:bg-accent-fill-hover"
            >
              {isLast ? strings.onboarding.finish : strings.onboarding.next}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
