/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { fuzenChangelogIcons } from "@fuzen/ui/vite"
import process from "node:process"

const host = process.env.TAURI_DEV_HOST

export default defineConfig(() => ({
  plugins: [
    react(),
    tailwindcss(),
    fuzenChangelogIcons({ changelog: "../CHANGELOG.md" }) as Plugin,
  ],
  clearScreen: false,
  server: {
    port: 1422,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1423,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**", "**/core/**", "**/cli/**"],
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
}))
