import { useEffect, useState } from "react"
import { motion } from "motion/react"
import { X } from "lucide-react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
import { BACKDROP_MOTION, MODAL_PANEL_MOTION, VIEW_ENTER_MOTION } from "../motion"
import { ONBOARDING_STEPS, type OnboardingStep } from "../onboarding"
import { useIsDevBuild, useSaveSettings, useSettings } from "../queries"
import { strings } from "../strings"
import { useToast } from "../toast"
import { AgentsMdRow } from "./AgentsMdRow"
import { AppearanceControls } from "./AppearanceControls"
import { BundledSkillCard } from "./BundledSkillCard"
import { CliPathRow } from "./CliPathRow"
import { CommitTextInput } from "./CommitTextInput"
import { McpSetupCard } from "./McpSetupCard"
import { ProjectIcon } from "./ProjectIcon"
import { ProjectSourceActions } from "./ProjectSourceActions"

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
  const { data: devBuild = false } = useIsDevBuild()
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
    <motion.div
      {...BACKDROP_MOTION}
      className="fixed inset-0 z-40 flex items-center justify-center bg-backdrop p-6"
    >
      <motion.div
        {...MODAL_PANEL_MOTION}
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
          <motion.div key={step} {...VIEW_ENTER_MOTION} className="flex flex-col gap-4">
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
                        <ProjectIcon config={project.config} projectUid={project.uid} className="size-3.5" />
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
              <p className="text-sm text-fg-secondary">
                {devBuild ? strings.settings.agentSetupDevHint : strings.onboarding.agentsBody}
              </p>
            </>
          ) : null}

          {step === "agents" && !devBuild ? (
            <>
              <CliPathRow />
              {projects.length === 0 ? (
                <p className="text-xs text-fg-muted">{strings.onboarding.noProjectsYet}</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {projects.map((project) => (
                    <AgentsMdRow key={project.uid} project={project} />
                  ))}
                </ul>
              )}
              <BundledSkillCard compact />
              <McpSetupCard />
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
          </motion.div>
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
      </motion.div>
    </motion.div>
  )
}
