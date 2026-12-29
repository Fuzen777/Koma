/** A Lucide icon and the words that call for it. The first rule with a matching word wins. */
type IconRule = readonly [icon: string, words: ReadonlyArray<string>]

const ICON_RULES: ReadonlyArray<IconRule> = [
  ["Smartphone", ["phone", "phones", "mobile", "android", "ios", "iphone"]],
  ["Tablet", ["tablet", "tablets", "ipad"]],
  ["Watch", ["watch", "wear", "smartwatch"]],
  ["Tv", ["tv", "television"]],
  ["Puzzle", ["extension", "extensions", "plugin", "plugins", "addon", "addons", "userscript"]],
  ["Gamepad2", ["game", "games", "gaming", "mod", "mods"]],
  ["Terminal", ["cli", "terminal", "console", "command", "shell"]],
  ["Plug", ["api", "apis", "integration", "integrations", "connector", "mcp", "sdk"]],
  ["Server", ["server", "servers", "backend", "daemon", "service", "services"]],
  ["Database", ["database", "databases", "db", "sql", "sqlite", "storage"]],
  ["Globe", ["web", "website", "site", "browser", "landing"]],
  ["Bot", ["bot", "bots", "agent", "agents", "ai"]],
  ["Palette", ["design", "ui", "theme", "themes", "style", "styles"]],
  ["Library", ["library", "libraries", "catalog", "collection"]],
  ["Volume2", ["music", "audio", "sound", "sounds", "player"]],
  ["Film", ["video", "videos", "movie", "movies", "media"]],
  ["Image", ["image", "images", "photo", "photos", "picture", "pictures", "icon", "icons"]],
  ["BookOpen", ["doc", "docs", "documentation", "wiki", "guide", "guides", "notes", "manual"]],
  ["Languages", ["translation", "translations", "localization", "i18n", "language", "languages"]],
  ["FlaskConical", ["test", "tests", "testing", "qa", "lab", "labs", "experiment", "experiments"]],
  ["Rocket", ["release", "releases", "deploy", "deployment", "launch"]],
  ["Download", ["installer", "installers", "download", "downloads", "downloader", "updater"]],
  ["Package", ["package", "packages", "build", "builds", "portable"]],
  ["Archive", ["backup", "backups", "archive", "archives"]],
  ["ShieldCheck", ["security", "auth", "privacy"]],
  ["Bell", ["notification", "notifications", "alert", "alerts"]],
  ["Cloud", ["cloud", "sync"]],
  ["Search", ["search", "finder"]],
  ["Calendar", ["calendar", "schedule", "planner"]],
  ["ChartColumn", ["analytics", "stats", "statistics", "dashboard", "report", "reports"]],
  ["Cpu", ["core", "engine", "firmware", "hardware"]],
  ["Settings", ["settings", "config", "configuration"]],
  ["Wrench", ["tool", "tools", "tooling", "script", "scripts", "util", "utils", "utilities"]],
  ["Monitor", ["desktop", "windows", "pc"]],
  ["AppWindow", ["app", "apps", "frontend", "client"]],
]

/** Whole lowercase words of a name; `PhoneApp`, `phone-app` and `Phone App` all split the same. */
function nameWords(name: string): string[] {
  return name
    .replace(/(\p{Ll}|\d)(\p{Lu})/gu, "$1 $2")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/** The Lucide icon matching a word of a subproject's name, or null when no word calls for one. */
export function iconFromSubprojectName(name: string): string | null {
  const words = new Set(nameWords(name))
  return ICON_RULES.find(([, keywords]) => keywords.some((word) => words.has(word)))?.[0] ?? null
}
