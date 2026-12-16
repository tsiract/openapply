import { join } from "node:path";
import * as db from "./db.js";
import { loadProfile, profileStatus } from "./profile.js";
import { pkgRoot } from "./paths.js";

/** kv key set when an agent first calls get_started: the dashboard's "Connect your AI agent" step reads it. */
const AGENT_SEEN = "agentSeenAt";

/** What setup still needs and the next steps. get_started and the dashboard's "Get set up" list both read this. */
export function setupStatus() {
  const status = profileStatus();
  const stats = db.jobStats();
  const hasTargets = !!loadProfile()?.targets?.titles?.length;
  const next: string[] = [];
  if (!status.hasResume) next.push("Ask the user for their resume file path, then call import_resume.");
  // The resume has its own step above, so the profile ask leaves it out.
  const ask = status.missing.filter(k => k !== "resume");
  if (ask.length) next.push(`Ask the user for: ${ask.join(", ")}; save with update_profile.`);
  if (!hasTargets) next.push("Ask what roles, locations and salary they want; save to profile.targets.");
  if (!stats.open) next.push("Run sync_jobs to build the local job index.");
  else next.push("Use list_matches to find roles that fit, or search_jobs for anything specific.");
  return { profile: status, index: stats, hasTargets, next };
}

export function markAgentSeen(): void {
  if (!db.kvGet(AGENT_SEEN)) db.kvSet(AGENT_SEEN, new Date().toISOString());
}

/** How to add OpenApply to one agent: a shell command, or a JSON snippet for clients that take an mcpServers block. */
export interface AgentConnect { name: string; command?: string; json?: string }

/** Whether an agent has called OpenApply yet, and how to add it to each common MCP client (as `openapply connect` prints). */
export function agentSetup(): { connected: boolean; agents: AgentConnect[] } {
  const mcp = join(pkgRoot, "dist", "mcp.js");
  return {
    connected: !!db.kvGet(AGENT_SEEN),
    agents: [
      { name: "Claude Code", command: `claude mcp add -s user openapply -- node ${mcp}` },
      { name: "Codex", command: `codex mcp add openapply -- node ${mcp}` },
      // TraeCode CLI is a fork of the Codex CLI, so it takes the same subcommand.
      { name: "TraeCode CLI", command: `traecli mcp add openapply -- node ${mcp}` },
      { name: "Cursor / VS Code / other MCP clients", json: `{ "openapply": { "command": "node", "args": ["${mcp}"] } }` },
    ],
  };
}

/** Why list_matches has nothing on a first run (no resume, no target roles, empty index), with the tool to call next; undefined when setup is done. */
export function emptyMatchesNote(): string | undefined {
  const s = setupStatus();
  const why = [
    !s.profile.hasResume && "No resume yet: ask the user for the file path and call import_resume.",
    !s.hasTargets && "No target roles yet: ask what roles they want and save them with update_profile (targets.titles).",
    !s.index.open && "The job index is empty: call sync_jobs.",
  ].filter(Boolean);
  return why.length ? `No matches because setup is not done. ${why.join(" ")}` : undefined;
}
