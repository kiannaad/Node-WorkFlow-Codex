import { homedir } from "node:os";
import { join, isAbsolute } from "node:path";
import { readFile } from "node:fs/promises";

export const codexHome = () => process.env.CODEX_HOME || join(homedir(), ".codex");
type ProjectSource = { projects(): Promise<Array<{ id: string; name: string; roots: Array<{ path: string }> }>> };
export async function workspaceOptions(source?: ProjectSource) {
  let state: Record<string, unknown> = {};
  try { state = JSON.parse(await readFile(join(codexHome(), ".codex-global-state.json"), "utf8")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  const options = new Map<string, { cwd: string; name: string }>();
  const add = (cwd: unknown, name?: string, authoritative = false) => {
    if (typeof cwd !== "string" || !isAbsolute(cwd)) return;
    const key = cwd.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
    if (!options.has(key) || authoritative) options.set(key, { cwd, name: name || cwd.split(/[\\/]/).filter(Boolean).at(-1) || cwd });
  };
  add(process.env.NODE_WORKFLOW_WORKSPACE);
  for (const [key, value] of Object.entries(state)) {
    if (/(?:^|:)active-workspace-roots(?::|$)/.test(key) && Array.isArray(value)) for (const cwd of value) add(cwd);
  }
  let nativeProjects: Awaited<ReturnType<ProjectSource["projects"]>> | undefined;
  if (source) {
    try { nativeProjects = await source.projects(); }
    catch (error) {
      // Only a genuinely older server may fall back. Operational failures must be visible.
      if ((error as { code?: number }).code !== -32601) throw error;
    }
  }
  if (nativeProjects !== undefined) {
    for (const project of nativeProjects) for (const root of project.roots) add(root.path, project.name, true);
  } else {
    const projects = Object.values((state["local-projects"] || {}) as Record<string, { rootPaths?: unknown[]; name?: string }>);
    for (const project of projects) for (const cwd of project.rootPaths || []) add(cwd, project.name, true);
  }
  for (const [key, value] of Object.entries(state)) {
    if (/(?:^|:)electron-saved-workspace-roots(?::|$)/.test(key) && Array.isArray(value)) for (const cwd of value) add(cwd);
  }
  return [...options.values()];
}
