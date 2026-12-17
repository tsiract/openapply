import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

/** Root of user state. Override with OPENAPPLY_HOME (tests use a temp dir). */
export function home(): string {
  return process.env.OPENAPPLY_HOME || join(homedir(), ".openapply");
}

export const paths = {
  get db() { return join(home(), "openapply.db"); },
  get profile() { return join(home(), "profile.json"); },
  /** Master resume, structured (see types.Resume). */
  get resume() { return join(home(), "resume.json"); },
  /** Raw text of whatever file the user imported, kept for the truth guard. */
  get resumeSource() { return join(home(), "resume-source.txt"); },
  /** One folder per job: packs/<jobId>/resume.pdf, cover-letter.pdf, pack.json */
  get packs() { return join(home(), "packs"); },
  get screenshots() { return join(home(), "screenshots"); },
  /** Persistent Chromium profile so ATS logins/cookies survive between runs. */
  get browserProfile() { return join(home(), "browser-profile"); },
  /** User-added boards, merged over the bundled data/boards.json. */
  get userBoards() { return join(home(), "boards.json"); },
};

/**
 * Create the state folders. The data folder holds a resume, a profile, browser cookies and maybe an API key, so on
 * macOS and Linux it is owner-only (0700): created that way, and tightened once if an older version made it 0755.
 */
export function ensureHome(): void {
  const root = home();
  const fresh = !existsSync(root);
  for (const d of [root, paths.packs, paths.screenshots, paths.browserProfile]) {
    mkdirSync(d, { recursive: true, mode: 0o700 });
  }
  if (process.platform !== "win32" && !process.env.OPENAPPLY_KEEP_MODE) {
    try { if (fresh || (statSync(root).mode & 0o077)) chmodSync(root, 0o700); } catch { /* not ours to change */ }
  }
}

/**
 * Write a file all at once: a temp file beside it, then a rename, so a crash or a full disk never leaves half a
 * profile or pack behind. Owner-only (0600) on macOS and Linux.
 */
export function writeFileAtomic(file: string, data: string | Uint8Array): void {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    writeFileSync(tmp, data, { mode: 0o600 });
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** A job's pack folder, without creating it (for reads). */
export function packPath(jobId: string): string {
  return join(paths.packs, jobId.replace(/[^a-zA-Z0-9._-]/g, "_"));
}

/** A job's pack folder, created if missing (for writes). */
export function packDir(jobId: string): string {
  const d = packPath(jobId);
  mkdirSync(d, { recursive: true });
  return d;
}

/**
 * The Claude Code command: OPENAPPLY_CLAUDE_BIN, else the native installer's ~/.local/bin/claude when it exists (a
 * LaunchAgent or service often runs without that folder on PATH), else plain `claude` from PATH.
 */
export function claudeBin(env: NodeJS.ProcessEnv = process.env): string {
  if (env.OPENAPPLY_CLAUDE_BIN) return env.OPENAPPLY_CLAUDE_BIN;
  const local = join(homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
  return existsSync(local) ? local : "claude";
}

/**
 * The TraeCode CLI command: OPENAPPLY_TRAE_BIN, else the native installer's ~/.local/bin/traecli when it exists, else
 * plain `traecli` from PATH.
 */
export function traeBin(env: NodeJS.ProcessEnv = process.env): string {
  if (env.OPENAPPLY_TRAE_BIN) return env.OPENAPPLY_TRAE_BIN;
  const local = join(homedir(), ".local", "bin", process.platform === "win32" ? "traecli.exe" : "traecli");
  return existsSync(local) ? local : "traecli";
}

/** Which local AI agent CLI drives OpenApply's model work: Claude Code's `claude` (default) or TraeCode CLI's `traecli`. */
export type AgentCli = "claude" | "trae";

/**
 * The agent CLI chosen by OPENAPPLY_AGENT: "trae" (or "trae-cli"/"traecli") picks TraeCode CLI; anything else keeps
 * Claude Code. This one switch moves the dashboard Draft/Ask work from one command to the other.
 */
export function agentCli(env: NodeJS.ProcessEnv = process.env): AgentCli {
  const v = (env.OPENAPPLY_AGENT ?? "").trim().toLowerCase();
  return v === "trae" || v === "trae-cli" || v === "traecli" ? "trae" : "claude";
}

/** The chosen agent CLI command. */
export function agentBin(env: NodeJS.ProcessEnv = process.env): string {
  return agentCli(env) === "trae" ? traeBin(env) : claudeBin(env);
}

/** The model the agent CLI runs: OPENAPPLY_AGENT_MODEL, else "auto" for TraeCode CLI, "sonnet" for Claude Code. */
export function agentModel(env: NodeJS.ProcessEnv = process.env): string {
  const m = env.OPENAPPLY_AGENT_MODEL?.trim();
  if (m) return m;
  return agentCli(env) === "trae" ? "auto" : "sonnet";
}

/** Package root (where data/ and ui/ live), resolved from src/ or dist/. */
export const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
