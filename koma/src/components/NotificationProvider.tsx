import type { ReactNode } from "react"
import { ToastProvider } from "@fuzen/ui/react"
import { useSettings } from "../queries"

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)"

/** Wraps the app in `@fuzen/ui`'s single toast stack, synced live to Settings → Notifications. */
export function NotificationProvider({ children }: { children: ReactNode }) {
  const { data: settings } = useSettings()
  const reducedMotion =
    typeof window !== "undefined" && window.matchMedia(REDUCED_MOTION_QUERY).matches

  return (
    <ToastProvider
      bottomOffset={16}
      showCountdown={settings?.notification_show_countdown ?? true}
      sound={settings?.notification_sound ?? false}
      keepHistory={settings?.notification_keep_history ?? true}
      reducedMotion={reducedMotion}
    >
      {children}
    </ToastProvider>
  )
}
