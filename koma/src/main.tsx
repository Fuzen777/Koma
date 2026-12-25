import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MotionConfig } from "motion/react"
import { attachTooltipHost } from "@fuzen/ui/core"
import { ToastOverlay } from "@fuzen/ui/tauri/react"
import { App } from "./App"
import { getEffectiveBackdrop, getSettings, onThemeChanged } from "./api"
import { followSystemColorScheme, setThemeMode } from "./colorScheme"
import { suppressNativeContextMenu } from "./contextMenu"
import "./index.css"

const isToastOverlay = new URLSearchParams(window.location.search).get("window") === "fuzen-toasts"
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

async function bootstrap() {
  suppressNativeContextMenu()
  followSystemColorScheme()
  // One host for every `data-tooltip`: the title bar's, popovers, and the What's New windows' (`manageTooltips={false}`).
  attachTooltipHost()

  if (isToastOverlay) {
    document.documentElement.dataset.window = "fuzen-toasts"
    const settings = await getSettings().catch(() => null)
    if (settings?.theme) {
      setThemeMode(settings.theme)
    }
    void onThemeChanged((theme) => setThemeMode(theme))
    const reducedMotion =
      typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION_QUERY).matches

    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <ToastOverlay reducedMotion={reducedMotion} manageTooltips={false} />
      </StrictMode>,
    )
    return
  }

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  })

  document.documentElement.dataset.backdrop = await getEffectiveBackdrop().catch(() => "off")

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </MotionConfig>
    </StrictMode>,
  )
}

void bootstrap()
