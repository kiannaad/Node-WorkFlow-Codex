import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { codexHome } from "./runtime-config.js";
import { join } from "node:path";

export type Point = { x: number; y: number };
export type CanvasState = { version: 1; cwd: string; threadIds: string[]; nodeOverrides: Record<string, { title?: string; summary?: string }>; nodePositions: Record<string, Point>; viewport?: { x: number; y: number; zoom: number } };

function normalized(cwd: string) {
  if (!/^(?:[A-Za-z]:\\|\\\\)/.test(cwd)) throw new Error("Workspace path must be an absolute Windows path");
  return cwd.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
}

export class CanvasStore {
  private file(cwd: string) {
    const digest = createHash("sha256").update(normalized(cwd)).digest("hex");
    return join(codexHome(), "node-workflow", `${digest}.json`);
  }
  async load(cwd: string): Promise<CanvasState> {
    const file = this.file(cwd);
    try {
      const data = JSON.parse(await readFile(file, "utf8")) as CanvasState;
      if (data.version !== 1) throw new Error(`Unsupported canvas schema version: ${data.version}`);
      const state: CanvasState = { version: 1, cwd, threadIds: Array.isArray(data.threadIds) ? data.threadIds.filter((x): x is string => typeof x === "string") : [], nodeOverrides: {}, nodePositions: {} };
      if (data.nodeOverrides && typeof data.nodeOverrides === "object") for (const [id, value] of Object.entries(data.nodeOverrides)) {
        if (!value || typeof value !== "object") continue;
        const v = value as Record<string, unknown>; const override: { title?: string; summary?: string } = {};
        if (typeof v.title === "string") override.title = v.title.slice(0, 300);
        if (typeof v.summary === "string") override.summary = v.summary.slice(0, 3000);
        if (Object.keys(override).length) state.nodeOverrides[id] = override;
      }
      if (data.nodePositions && typeof data.nodePositions === "object") for (const [id, value] of Object.entries(data.nodePositions)) {
        if (!value || typeof value !== "object") continue;
        const point = value as Record<string, unknown>; if (Number.isFinite(point.x) && Number.isFinite(point.y)) state.nodePositions[id] = { x: point.x as number, y: point.y as number };
      }
      if (data.viewport && Number.isFinite(data.viewport.x) && Number.isFinite(data.viewport.y) && Number.isFinite(data.viewport.zoom)) state.viewport = { x: data.viewport.x, y: data.viewport.y, zoom: data.viewport.zoom };
      return state;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, cwd, threadIds: [], nodeOverrides: {}, nodePositions: {} };
      throw e;
    }
  }
  async save(cwd: string, state: CanvasState): Promise<void> {
    const file = this.file(cwd);
    await mkdir(join(codexHome(), "node-workflow"), { recursive: true });
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    const safe: CanvasState = { version: 1, cwd, threadIds: [...new Set(state.threadIds.filter((x) => typeof x === "string"))], nodeOverrides: {}, nodePositions: {} };
    for (const [id, value] of Object.entries(state.nodeOverrides)) safe.nodeOverrides[id] = { ...(typeof value.title === "string" ? { title: value.title.slice(0, 300) } : {}), ...(typeof value.summary === "string" ? { summary: value.summary.slice(0, 3000) } : {}) };
    for (const [id, value] of Object.entries(state.nodePositions)) if (Number.isFinite(value.x) && Number.isFinite(value.y)) safe.nodePositions[id] = { x: value.x, y: value.y };
    if (state.viewport && [state.viewport.x, state.viewport.y, state.viewport.zoom].every(Number.isFinite)) safe.viewport = state.viewport;
    await writeFile(temp, JSON.stringify(safe), { encoding: "utf8", flag: "wx" });
    await rename(temp, file);
  }
}
