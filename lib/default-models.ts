/**
 * Where the app runs on the user's own machine (the dev server or the desktop
 * app), every picker starts on the Claude Code models their plan already
 * covers. The ids must match scripts/claude-bridge.mjs.
 */
export const LOCAL_DEFAULT_MODELS = [
  "claude-code/haiku",
  "claude-code/sonnet",
  "claude-code/opus",
];

export const LOCAL_GENERATOR_MODEL = "claude-code/sonnet";

/** The desktop app is served from tauri://localhost, so it counts as local. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "tauri.localhost"]);

export function isLocalApp(
  hostname = typeof window === "undefined" ? "" : window.location.hostname,
): boolean {
  return LOCAL_HOSTS.has(hostname);
}
