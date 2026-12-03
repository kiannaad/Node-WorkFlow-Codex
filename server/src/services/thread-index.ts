import type { AppServerClient } from "../app-server-client.js";
import { CanvasStore, type CanvasState } from "../canvas-store.js";
import { project, treePositions, type GraphSnapshot, type ThreadSnapshot, type Turn } from "../graph-projector.js";
import { ReadCache } from "./read-cache.js";
import { createHash } from "node:crypto";

const obj = (v: unknown) => (v && typeof v === "object" ? v as Record<string, unknown> : {});
const page = (v: unknown) => obj(v);

export class ThreadIndex {
  private snapshots = new Map<string, { expires: number; value: Promise<ThreadSnapshot> }>();
  private workspaceRows = new ReadCache<Record<string, unknown>[]>(32);
  private answers = new ReadCache<{ data: Array<{ item: Record<string, unknown>; turnId: string }>; nextCursor: null }>(128);
  private metadata = new Map<string, string>();
  private listVersions = new WeakMap<Record<string, unknown>[], string>();
  private projections = new Map<string, { signature: string; threads: ThreadSnapshot[]; graph: GraphSnapshot }>();
  invalidate(threadId?: string) {
    this.workspaceRows.clear();
    if (threadId) {
      this.snapshots.delete(threadId);
      this.answers.deleteWhere(key => key.startsWith(threadId + "\0"));
    } else { this.snapshots.clear(); this.answers.clear(); }
  }
  constructor(private app: AppServerClient, private store = new CanvasStore()) {
    app.on("notification", (method: string, params: Record<string, unknown>) => {
      if (!/^(?:thread\/(?:started|updated|archived|unarchived|name\/updated)|turn\/(?:started|completed|failed|cancelled))$/.test(method)) return;
      const id = params.threadId ?? obj(params.thread).id;
      this.invalidate(typeof id === "string" ? id : undefined);
    });
    app.on("disconnected", () => this.invalidate());
  }

  private rows(cwd: string, archived: boolean) {
    return this.workspaceRows.get(cwd.toLowerCase() + "|" + archived, 15000, async () => {
      const rows: Record<string, unknown>[] = [];
      let cursor: string | undefined;
      do {
        const result = await this.app.listThreads({ cwd, archived, cursor });
        rows.push(...result.data);
        cursor = result.nextCursor || undefined;
      } while (cursor);
      for (const row of rows) {
        if (typeof row.id !== "string") continue;
        const signature = JSON.stringify([row.updatedAt, row.name, row.preview, row.forkedFromId, row.status, archived]);
        const previous = this.metadata.get(row.id);
        if (previous !== undefined && previous !== signature) {
          this.snapshots.delete(row.id);
          this.answers.deleteWhere(key => key.startsWith(row.id + "\0"));
        }
        this.metadata.set(row.id, signature);
      }
      while (this.metadata.size > 10000) this.metadata.delete(this.metadata.keys().next().value!);
      return rows;
    });
  }

  async list(cwd: string, archived = false, cursor?: string, since?: string) {
    const rows = await this.rows(cwd, archived);
    let revision = this.listVersions.get(rows);
    if (!revision) {
      revision = createHash("sha256").update(JSON.stringify(rows.map(row => [row.id, row.updatedAt, row.name, row.preview, row.status, row.forkedFromId]))).digest("hex");
      this.listVersions.set(rows, revision);
    }
    if (!cursor && since === revision) return { data: [], nextCursor: null, revision, unchanged: true };
    const offset = cursor ? Number(cursor) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid list cursor");
    return { data: rows.slice(offset, offset + 100).map((raw) => {
      const t = obj(raw);
      return { id: t.id, name: t.name, preview: t.preview, cwd: t.cwd, status: obj(t.status).type || t.status, updatedAt: t.updatedAt, createdAt: t.createdAt, forkedFromId: t.forkedFromId };
    }), nextCursor: offset + 100 < rows.length ? String(offset + 100) : null, revision, unchanged: false };
  }

  private async readThread(id: string, cache: Map<string, ThreadSnapshot>): Promise<ThreadSnapshot> {
    const cached = cache.get(id);
    if (cached) return cached;
    let entry = this.snapshots.get(id);
    if (!entry || entry.expires <= Date.now()) {
      // Share pending reads too: simultaneous canvas requests must not duplicate RPCs.
      const value = this.loadThread(id);
      entry = { expires: Infinity, value };
      this.snapshots.delete(id);
      this.snapshots.set(id, entry);
      if (this.snapshots.size > 200) this.snapshots.delete(this.snapshots.keys().next().value!);
      const own = entry;
      void value.then(snapshot => {
        if (this.snapshots.get(id) === own) own.expires = Date.now() + (snapshot.turns.some(turn => turn.status === "inProgress") ? 1500 : 60000);
      }, () => undefined);
      void value.catch(() => { if (this.snapshots.get(id) === own) this.snapshots.delete(id); });
    }
    const snapshot = await entry.value;
    cache.set(id, snapshot);
    return snapshot;
  }

  private async loadThread(id: string): Promise<ThreadSnapshot> {
    const response = page(await this.app.readThread(id));
    const thread = obj(response.thread);
    if (thread.id !== id) throw new Error("App Server returned a mismatched thread");
    const snapshot: ThreadSnapshot = { id, name: typeof thread.name === "string" ? thread.name : null, preview: String(thread.preview || ""), cwd: String(thread.cwd || ""), forkedFromId: typeof thread.forkedFromId === "string" ? thread.forkedFromId : null, sessionId: String(thread.sessionId || ""), turns: [] };
    let cursor: string | undefined;
    do {
      const result = page(await this.app.listTurns(id, cursor));
      const turns = Array.isArray(result.data) ? result.data as Turn[] : [];
      snapshot.turns.push(...turns);
      cursor = typeof result.nextCursor === "string" ? result.nextCursor : undefined;
    } while (cursor);
    return snapshot;
  }

  async canvas(cwd: string, candidate?: CanvasState) {
    const state = candidate ?? await this.store.load(cwd);
    // The active index detects edits made by Desktop, including sessions without local events.
    const [archived] = await Promise.all([this.rows(cwd, true), this.rows(cwd, false)]);
    const archivedIds = new Set(archived.map(thread => String(thread.id)));
    const visibleState = { ...state, threadIds: state.threadIds.filter(id => !archivedIds.has(id)) };
    const cache = new Map<string, ThreadSnapshot>();
    const load = async (id: string) => {
      let thread = await this.readThread(id, cache);
      if (thread.cwd?.toLowerCase() !== cwd.toLowerCase()) throw new Error("会话不属于当前工作区");
      let guard = 0;
      while (thread.forkedFromId && !archivedIds.has(thread.forkedFromId) && guard++ < 20) {
        const parent = await this.readThread(thread.forkedFromId, cache);
        if (parent.cwd && parent.cwd.toLowerCase() !== cwd.toLowerCase()) throw new Error("Ancestor thread is outside this workspace");
        thread = parent;
      }
    };
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(6, visibleState.threadIds.length) }, async () => {
      while (next < visibleState.threadIds.length) await load(visibleState.threadIds[next++]);
    }));
    // Keep projection order stable regardless of RPC completion order.
    const ordered = [...cache.values()].sort((a, b) => visibleState.threadIds.indexOf(a.id) - visibleState.threadIds.indexOf(b.id));
    const key = cwd.toLowerCase();
    const signature = JSON.stringify([visibleState.threadIds, visibleState.nodePositions, visibleState.nodeOverrides]);
    const previous = this.projections.get(key);
    if (previous && previous.signature === signature && previous.threads.length === ordered.length && ordered.every((thread, i) => thread === previous.threads[i])) {
      return { canvas: visibleState, graph: previous.graph };
    }
    const graph = project(visibleState, ordered);
    this.projections.delete(key);
    this.projections.set(key, { signature, threads: ordered, graph });
    if (this.projections.size > 8) this.projections.delete(this.projections.keys().next().value!);
    return { canvas: visibleState, graph };
  }

  async openRoot(cwd: string, rootId: string) {
    const root = (await this.app.readThread(rootId)).thread;
    if (root.id !== rootId || String(root.cwd || "").toLowerCase() !== cwd.toLowerCase()) throw new Error("无法在当前工作区打开此根会话");
    const children = new Map<string, string[]>();
    for (const archived of [false]) {
      let cursor: string | undefined;
      do {
        const result = await this.app.listThreads({ cwd, archived, cursor });
        for (const thread of result.data) {
          if (typeof thread.id !== "string" || typeof thread.forkedFromId !== "string") continue;
          const siblings = children.get(thread.forkedFromId) || [];
          siblings.push(thread.id);
          children.set(thread.forkedFromId, siblings);
        }
        cursor = result.nextCursor || undefined;
      } while (cursor);
    }
    const ids = new Set([rootId]);
    for (const id of ids) for (const child of children.get(id) || []) ids.add(child);
    return this.select(cwd, [...ids]);
  }

  async archive(cwd: string, threadId: string, entireTree: boolean) {
    const thread = (await this.app.readThread(threadId)).thread;
    if (String(thread.cwd || "").toLowerCase() !== cwd.toLowerCase()) throw new Error("会话不属于当前工作区");
    if (entireTree && thread.forkedFromId) throw new Error("整树归档必须从根会话发起");
    const ids = new Set([threadId]);
    if (entireTree) {
      const children = new Map<string, string[]>();
      let cursor: string | undefined;
      do {
        const result = await this.app.listThreads({ cwd, archived: false, cursor });
        for (const row of result.data) {
          if (typeof row.id !== "string" || typeof row.forkedFromId !== "string") continue;
          const siblings = children.get(row.forkedFromId) || [];
          siblings.push(row.id);
          children.set(row.forkedFromId, siblings);
        }
        cursor = result.nextCursor || undefined;
      } while (cursor);
      for (const id of ids) for (const child of children.get(id) || []) ids.add(child);
    }
    const archived: string[] = [];
    const failures: Array<{ threadId: string; error: string }> = [];
    for (const id of [...ids].reverse()) {
      // Keep the root visible when any descendant could not be archived.
      if (id === threadId && entireTree && failures.length) continue;
      try {
        await this.app.request("thread/archive", { threadId: id });
        archived.push(id);
      } catch (error) {
        failures.push({ threadId: id, error: error instanceof Error ? error.message : "归档失败" });
      }
    }
    for (const id of archived) this.invalidate(id);
    return { archived, failures };
  }

  async select(cwd: string, threadIds: string[]) {
    if (threadIds.length > 200) throw new Error("Select at most 200 sessions");
    const state = await this.store.load(cwd);
    state.threadIds = [...new Set(threadIds)];
    const result = await this.canvas(cwd, state);
    await this.store.save(cwd, state);
    return result;
  }

  async arrange(cwd: string) {
    const { canvas, graph } = await this.canvas(cwd);
    Object.assign(canvas.nodePositions, treePositions(graph).positions);
    await this.store.save(cwd, canvas);
    return { canvas, graph: { ...graph, nodes: graph.nodes.map(node => ({ ...node, position: canvas.nodePositions[node.id] })) } };
  }

  async updateNode(cwd: string, turnId: string, patch: { title?: string; summary?: string; position?: { x: number; y: number } }) {
    if (turnId.length > 128) throw new Error("Invalid turn id");
    const state: CanvasState = await this.store.load(cwd);
    const override = { ...(state.nodeOverrides[turnId] || {}) };
    if (typeof patch.title === "string") override.title = patch.title.slice(0, 300);
    if (typeof patch.summary === "string") override.summary = patch.summary.slice(0, 3000);
    if (patch.title !== undefined || patch.summary !== undefined) state.nodeOverrides[turnId] = override;
    if (patch.position && Number.isFinite(patch.position.x) && Number.isFinite(patch.position.y)) state.nodePositions[turnId] = { x: patch.position.x, y: patch.position.y };
    await this.store.save(cwd, state);
    return patch.title !== undefined || patch.summary !== undefined ? this.canvas(cwd) : { ok: true };
  }

  async updateViewport(cwd: string, viewport: { x: number; y: number; zoom: number }) {
    if (![viewport.x, viewport.y, viewport.zoom].every(Number.isFinite) || viewport.zoom < 0.05 || viewport.zoom > 3) throw new Error("Invalid viewport");
    const state = await this.store.load(cwd); state.viewport = viewport; await this.store.save(cwd, state); return { ok: true };
  }

  async turns(threadId: string, cursor?: string) { return this.app.listTurns(threadId, cursor); }
  answer(threadId: string, turnId: string) {
    return this.answers.get(threadId + "\0" + turnId, 15000, async () => {
      const messages: Array<{ item: Record<string, unknown>; turnId: string }> = [];
      let cursor: string | undefined;
      do {
        const result = await this.items(threadId, turnId, cursor);
        messages.push(...result.data.filter(entry => entry.item.type === "agentMessage"));
        cursor = result.nextCursor || undefined;
      } while (cursor);
      const final = messages.filter(entry => entry.item.phase === "final_answer").at(-1) || messages.filter(entry => entry.item.phase == null).at(-1);
      return { data: final ? [final] : [], nextCursor: null };
    });
  }
  async items(threadId: string, turnId: string, cursor?: string) {
    type Entry = { item: Record<string, unknown>; turnId: string; outputDeferred?: boolean };
    const result = await this.app.listItems(threadId, turnId, cursor) as { data: Entry[]; nextCursor?: string | null };
    const deferred = result.data.filter(entry => entry.outputDeferred && entry.item.type === "agentMessage" && typeof entry.item.id === "string");
    if (!deferred.length) return result;
    const hydrated = new Map<string, Entry>();
    for (let offset = 0; offset < deferred.length; offset += 100) {
      const page = await this.app.request<{ data: Entry[] }>("thread/items/read", {
        threadId, turnId, itemIds: deferred.slice(offset, offset + 100).map(entry => entry.item.id),
      });
      for (const entry of page.data) hydrated.set(String(entry.item.id), entry);
    }
    return { ...result, data: result.data.map(entry => hydrated.get(String(entry.item.id)) || entry) };
  }
  async turnItems(threadId: string, turnId: string) { return this.app.listItems(threadId, turnId); }
  async threadItems(threadId: string, cursor?: string) { return this.app.listThreadItems(threadId, cursor); }
}
