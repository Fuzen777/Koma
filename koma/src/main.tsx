import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MotionConfig } from "motion/react"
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
