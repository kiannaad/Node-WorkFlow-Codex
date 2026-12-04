import { homedir } from "node:os";
import { join, isAbsolute } from "node:path";
import { readFile, stat, mkdir, writeFile, rename } from "node:fs/promises";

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
  const valid = await Promise.all([...options.values()].map(async option =>
    await stat(option.cwd).then(info => info.isDirectory()).catch(() => false) ? option : undefined));
  return valid.filter((option): option is { cwd: string; name: string } => Boolean(option));
}

const workspacePreference = () => join(codexHome(), "node-workflow", "last-workspace.json");
export async function rememberWorkspace(cwd: string) {
  await mkdir(join(codexHome(), "node-workflow"), { recursive: true });
  const path = workspacePreference();
  const temporary = `${path}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, JSON.stringify({ cwd }), "utf8");
  await rename(temporary, path);
}
export async function initialWorkspace(source?: ProjectSource) {
  const options = await workspaceOptions(source);
  let previous = "";
  try { previous = JSON.parse(await readFile(workspacePreference(), "utf8")).cwd || ""; }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT" && !(error instanceof SyntaxError)) throw error; }
  const key = (path: string) => path.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
  const selected = options.find(option => key(option.cwd) === key(previous)) || options[0];
  if (!selected) throw new Error("未找到有效的 Desktop 工作区");
  return selected.cwd;
}
