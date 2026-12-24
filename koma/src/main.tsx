import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MotionConfig } from "motion/react"
import { attachTooltipHost } from "@fuzen/ui/core"
import { App } from "./App"
import { getEffectiveBackdrop } from "./api"
import { followSystemColorScheme } from "./colorScheme"
import { suppressNativeContextMenu } from "./contextMenu"
import "./index.css"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
})

async function bootstrap() {
  suppressNativeContextMenu()
  followSystemColorScheme()
  // One host for every `data-tooltip`: the title bar's, and the What's New windows' (`manageTooltips={false}`).
  attachTooltipHost()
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
