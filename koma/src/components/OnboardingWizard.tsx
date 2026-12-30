import { useEffect, useState } from "react"
import { Button, WizardStepper } from "@fuzen/ui/react"
import { formatApiError } from "../api"
import type { ProjectSummary } from "../bindings/ProjectSummary"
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
import { Dialog } from "./Dialog"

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
    <Dialog
      title={strings.onboarding.title}
      size="lg"
      onClose={onClose}
      closeOnBackdrop={false}
      closeOnEscape={false}
      footerStart={
        <Button variant="boxless" disabled={stepIndex === 0} onClick={() => goTo(-1)}>
          {strings.onboarding.back}
        </Button>
      }
      footer={
        <Button variant="primary" onClick={() => goTo(1)}>
          {isLast ? strings.onboarding.finish : strings.onboarding.next}
        </Button>
      }
    >
      <WizardStepper
        pace="onboarding"
        aria-label={strings.onboarding.title}
        steps={ONBOARDING_STEPS.map((id) => ({ id, label: strings.onboarding.steps[id] }))}
        activeIndex={stepIndex}
        onStepSelect={(index) => setStep(ONBOARDING_STEPS[index])}
      >
        <div className="flex min-h-64 flex-col gap-4">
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
                        data-tooltip={project.path}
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

                    />
                    <span className="text-xs text-fg-muted">
                      {strings.settings.commentAuthorNameHint}
                    </span>
                  </label>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </WizardStepper>
    </Dialog>
  )
}
