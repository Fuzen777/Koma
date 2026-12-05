/** Steps of the setup wizard, in order. */
export const ONBOARDING_STEPS = ["projects", "agents", "personalize"] as const

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number]

/** The wizard opens by itself only on a first launch: nothing tracked yet and not shown this session. */
export function shouldAutoOpenOnboarding(
  projectsLoaded: boolean,
  projectCount: number,
  alreadyShown: boolean,
): boolean {
  return projectsLoaded && projectCount === 0 && !alreadyShown
}
