import { homedir } from "node:os";
import { join, isAbsolute } from "node:path";
import { readFile } from "node:fs/promises";

export const codexHome = () => process.env.CODEX_HOME || join(homedir(), ".codex");
export async function workspaceOptions() {
  let state: Record<string, unknown> = {};
  try { state = JSON.parse(await readFile(join(codexHome(), ".codex-global-state.json"), "utf8")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const options = new Map<string, { cwd: string; name: string }>();
  const add = (cwd: unknown, name?: string) => {
    if (typeof cwd !== "string" || !isAbsolute(cwd)) return;
    const key = cwd.toLowerCase();
    if (!options.has(key)) options.set(key, { cwd, name: name || cwd.split(/[\\/]/).filter(Boolean).at(-1) || cwd });
  };
  add(process.env.NODE_WORKFLOW_WORKSPACE);
  for (const [key, value] of Object.entries(state)) {
    if (/(?:^|:)active-workspace-roots(?::|$)/.test(key) && Array.isArray(value)) for (const cwd of value) add(cwd);
  }
  const projects = Object.values((state["local-projects"] || {}) as Record<string, { rootPaths?: unknown[]; name?: string }>);
  for (const project of projects) for (const cwd of project.rootPaths || []) {
    add(cwd, project.name);
    if (typeof cwd === "string" && project.name) options.set(cwd.toLowerCase(), { cwd, name: project.name });
  }
  for (const [key, value] of Object.entries(state)) {
    if (/(?:^|:)electron-saved-workspace-roots(?::|$)/.test(key) && Array.isArray(value)) for (const cwd of value) add(cwd);
  }
  return [...options.values()];
}
