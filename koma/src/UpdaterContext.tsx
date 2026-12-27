import { createContext, useContext } from "react"
import type { FuzenUpdaterController } from "@fuzen/ui/tauri/react"

export interface KomaUpdaterContextValue {
  controller: FuzenUpdaterController | null
  openOffer: () => void
  safeApplyUpdate: () => Promise<void>
  safeRepairInstall: () => Promise<void>
  safeSwitchToPortable: () => Promise<void>
}

export const UpdaterContext = createContext<KomaUpdaterContextValue>({
  controller: null,
  openOffer: () => {},
  safeApplyUpdate: async () => {},
  safeRepairInstall: async () => {},
  safeSwitchToPortable: async () => {},
})

export function useKomaUpdater(): KomaUpdaterContextValue {
  return useContext(UpdaterContext)
}
