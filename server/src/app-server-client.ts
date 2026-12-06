import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { EventEmitter } from "node:events";
import { open } from "node:fs/promises";
import { extname, isAbsolute } from "node:path";
import { composerCatalog, composerReferences } from "./composer-catalog.js";
import { ReadCache } from "./services/read-cache.js";

type RpcResponse = { id: string | number; result?: unknown; error?: { code?: number; message?: string; data?: unknown } };
export type ApprovalRequest = { id: string | number; method: string; params: Record<string, unknown> };
export type Decision = "accept" | "acceptForSession" | "decline" | "cancel";

export class AppServerClient extends EventEmitter {
  private composerCache = new ReadCache<Awaited<ReturnType<typeof composerCatalog>>>(16);
  async composerOptions(cwd: string) {
    await this.start();
    return this.composerCache.get(cwd.toLowerCase(), 30000, () => composerCatalog(this, cwd));
  }
  private modelCatalog = new ReadCache<Array<{ model: string; displayName: string }>>(16);
  private threadHeaders = new ReadCache<{ thread: Record<string, unknown> }>(256);
  private child?: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: NodeJS.Timeout }>();
  private ready?: Promise<void>;
  private stderrTail = "";
  private closing = false;
  private closePromise?: Promise<void>;

  async start(): Promise<void> {
    if (this.closing) throw new Error("Codex App Server is closing");
    if (this.ready) return this.ready;
    this.ready = new Promise<void>((resolve, reject) => {
      let cli = process.env.CODEX_CLI_PATH;
      if (!cli) {
        try { cli = execFileSync("where.exe", ["codex"], { encoding: "utf8", windowsHide: true }).split(/\r?\n/).find((path) => /\.cmd$/i.test(path.trim()))?.trim(); } catch { /* report below */ }
      }
      if (!cli || !isAbsolute(cli) || ![".cmd", ".exe"].includes(extname(cli).toLowerCase())) { reject(new Error("Codex CLI was not found. Set CODEX_CLI_PATH to its absolute .cmd or .exe path.")); return; }
      this.child = spawn("cmd.exe", ["/d", "/s", "/c", "call", cli, "app-server", "--stdio"], {
        windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
      });
      const child = this.child;
      child.on("error", (e) => reject(new Error(`Could not start Codex App Server: ${e.message}`)));
      child.stderr.on("data", (data: Buffer) => { this.stderrTail = (this.stderrTail + data.toString("utf8")).slice(-2000); });
      createInterface({ input: child.stdout }).on("line", (line) => this.handleLine(line));
      child.on("exit", (code, signal) => {
        this.threadHeaders.clear(); this.modelCatalog.clear(); this.composerCache.clear();
        const error = new Error(`Codex App Server exited (${code ?? signal ?? "unknown"})${this.stderrTail.trim() ? `: ${this.stderrTail.trim().slice(-1200)}` : ""}`);
        for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(error); }
        this.pending.clear();
        this.emit("disconnected", error.message);
      });
      void this.request("initialize", {
        clientInfo: { name: "codex-node-workflow", title: "Codex Node Workflow", version: "0.1.52" },
        capabilities: { experimentalApi: true, requiredHumanApproval: true, requestAttestation: false },
      }).then(() => {
        this.notify("initialized", {});
        resolve();
      }, reject);
    });
    return this.ready;
  }

  private handleLine(line: string): void {
    let message: Record<string, unknown>;
    try { message = JSON.parse(line) as Record<string, unknown>; } catch { this.emit("log", "Ignored malformed App Server JSONL frame"); return; }
    if ("method" in message && "id" in message && !("result" in message)) {
      this.emit("approval", { id: message.id as string | number, method: message.method as string, params: (message.params ?? {}) as Record<string, unknown> } satisfies ApprovalRequest);
      return;
    }
    if ("method" in message) {
      if (["skills/changed", "plugin/changed"].includes(String(message.method))) this.composerCache.clear();
      const params = (message.params ?? {}) as Record<string, unknown>;
      const thread = params.thread as Record<string, unknown> | undefined;
      const id = params.threadId ?? thread?.id;
      if (/^(?:thread\/(?:started|updated|archived|unarchived|name\/updated)|turn\/(?:started|completed|failed|cancelled))$/.test(String(message.method))) {
        this.threadHeaders.deleteWhere(key => typeof id !== "string" || key === id);
      }
      this.emit("notification", message.method as string, (message.params ?? {}) as Record<string, unknown>);
      return;
    }
    const response = message as unknown as RpcResponse;
    const id = Number(response.id);
    const pending = this.pending.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(id);
    if (response.error) pending.reject(Object.assign(new Error(response.error.message || "App Server request failed"), { code: response.error.code }));
    else pending.resolve(response.result);
  }

  request<T = Record<string, unknown>>(method: string, params: Record<string, unknown>): Promise<T> {
    if (["thread/name/set", "thread/archive", "thread/unarchive", "thread/settings/update", "thread/resume", "turn/start"].includes(method)) {
      this.threadHeaders.deleteWhere(key => key === params.threadId);
    }
    if (this.closing || !this.child || this.child.exitCode !== null) return Promise.reject(new Error("Codex App Server is not running"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Codex App Server request timed out: ${method}`)); }, 30_000);
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      this.child!.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`, (error) => {
        if (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
      });
    });
  }

  private notify(method: string, params: Record<string, unknown>): void {
    this.child?.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }

  private forkHeaders = new Map<string, string | null>();
  private async recoverFork(thread: Record<string, unknown>) {
    if (thread.forkedFromId || typeof thread.path !== "string" || extname(thread.path) !== ".jsonl") return;
    const key = String(thread.id) + ":" + thread.path;
    if (this.forkHeaders.has(key)) {
      const parent = this.forkHeaders.get(key);
      if (parent) thread.forkedFromId = parent;
      return;
    }
    try {
      const handle = await open(thread.path, "r");
      try {
        const buffer = Buffer.alloc(128 * 1024);
        const { bytesRead } = await handle.read(buffer);
        const newline = buffer.subarray(0, bytesRead).indexOf(10);
        if (newline < 0) return;
        const header = JSON.parse(buffer.toString("utf8", 0, newline));
        if (header.type === "session_meta" && header.payload?.id === thread.id && typeof header.payload.forked_from_id === "string") {
          thread.forkedFromId = header.payload.forked_from_id;
        }
        if (header.type === "session_meta" && header.payload?.id === thread.id) {
          if (this.forkHeaders.size >= 10000) this.forkHeaders.delete(this.forkHeaders.keys().next().value!);
          this.forkHeaders.set(key, typeof thread.forkedFromId === "string" ? thread.forkedFromId : null);
        }
      } finally { await handle.close(); }
    } catch { /* The indexed thread may have moved or may not yet be saved. */ }
  }

  async listThreads(input: { cwd: string; archived: boolean; cursor?: string }) {
    await this.start();
    const page = await this.request<{ data: Record<string, unknown>[]; nextCursor: string | null }>("thread/list", { cwd: input.cwd, archived: input.archived, cursor: input.cursor, limit: 100, modelProviders: [] });
    for (let i = 0; i < page.data.length; i += 12) await Promise.all(page.data.slice(i, i + 12).map(thread => this.recoverFork(thread)));
    return page;
  }
  async projects() {
    await this.start();
    const projects: Array<{ id: string; name: string; roots: Array<{ path: string }> }> = [];
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const result = await this.request<{ data: typeof projects; nextCursor?: string | null }>("project/list", { cursor, limit: 100, sortKey: "position", sortDirection: "asc" });
      projects.push(...result.data);
      cursor = result.nextCursor || undefined;
      if (cursor && seenCursors.has(cursor)) throw new Error("Project listing returned a repeated cursor");
      if (cursor) seenCursors.add(cursor);
    } while (cursor);
    return projects;
  }
  readThread(threadId: string) {
    return this.threadHeaders.get(threadId, 5000, async () => {
      await this.start();
      const result = await this.request<{ thread: Record<string, unknown> }>("thread/read", { threadId, includeTurns: false });
      if (result.thread) await this.recoverFork(result.thread);
      return result;
    });
  }
  async listTurns(threadId: string, cursor?: string) { await this.start(); return this.request("thread/turns/list", { threadId, cursor, sortDirection: "asc", itemsView: "summary" }); }
  async listItems(threadId: string, turnId: string, cursor?: string) { await this.start(); return this.request("thread/items/list", { threadId, turnId, cursor, sortDirection: "asc" }); }
  async listThreadItems(threadId: string, cursor?: string) { await this.start(); return this.request("thread/items/list", { threadId, cursor, sortDirection: "asc" }); }
  models(modelProvider?: string) {
    return this.modelCatalog.get(modelProvider || "", 300000, () => this.loadModels(modelProvider));
  }
  private async loadModels(modelProvider?: string) {
    await this.start();
    const models = new Map<string, { model: string; displayName: string }>();
    let cursor: string | undefined;
    do {
      const page: { data: Array<{ model: string; displayName: string; hidden?: boolean }>; nextCursor?: string } =
        await this.request("model/list", { cursor, modelProvider, includeHidden: false });
      for (const row of page.data) if (!row.hidden) models.set(row.model, { model: row.model, displayName: row.displayName });
      cursor = page.nextCursor || undefined;
    } while (cursor);
    return [...models.values()];
  }
  async updateModel(threadId: string, model: string) {
    try {
      await this.request("thread/settings/update", { threadId, model });
    } catch (error) {
      if (!(error instanceof Error) || !/^thread not found:/i.test(error.message)) throw error;
      await this.request("thread/resume", { threadId, model, excludeTurns: true });
      await this.request("thread/settings/update", { threadId, model });
    }
  }
  private input(prompt: string, attachments: Array<{ path: string; image: boolean }>, preciseTitle = false) {
    const files = attachments.filter((file) => !file.image);
    const request = preciseTitle ? prompt + "\n\n[Node Workflow 精确标题]\n请仅输出有效 JSON 对象，字段为 title 和 answer。title 是不超过 60 字的本轮回答精确标题；answer 是完整 Markdown 回答。不要使用代码围栏或额外文本。" : prompt;
    const text = files.length ? request + "\n\n本机附件路径：\n" + files.map((file) => file.path).join("\n") : request;
    return [{ type: "text", text, text_elements: [] }, ...attachments.filter((file) => file.image).map((file) => ({ type: "localImage", path: file.path }))];
  }
  async startRoot(cwd: string, prompt: string, model?: string, attachments: Array<{ path: string; image: boolean }> = [], preciseTitle = false) {
    await this.start();
    const references = /(?:^|\s)[/@][\p{L}\p{N}_]/u.test(prompt) ? composerReferences(prompt, await this.composerOptions(cwd)) : [];
    const started = await this.request<{ thread: { id: string } }>("thread/start", { cwd, model });
    const turn = await this.request<{ turn: { id: string } }>("turn/start", { threadId: started.thread.id, cwd, input: [...this.input(prompt, attachments, preciseTitle), ...references], model });
    return { threadId: started.thread.id, turnId: turn.turn.id };
  }
  async forkAt(threadId: string, lastTurnId: string, prompt: string, model?: string, attachments: Array<{ path: string; image: boolean }> = [], preciseTitle = false) {
    await this.start();
    let references: ReturnType<typeof composerReferences> = [];
    if (/(?:^|\s)[/@][\p{L}\p{N}_]/u.test(prompt)) {
      const original = await this.readThread(threadId);
      references = composerReferences(prompt, await this.composerOptions(String(original.thread.cwd || "")));
    }
    const fork = await this.request<{ thread: { id: string } }>("thread/fork", { threadId, lastTurnId, excludeTurns: true, model });
    const turn = await this.request<{ turn: { id: string } }>("turn/start", { threadId: fork.thread.id, input: [...this.input(prompt, attachments, preciseTitle), ...references], model });
    return { threadId: fork.thread.id, turnId: turn.turn.id };
  }
  private nodeSubmissions = new Set<string>();
  async sendFromNode(threadId: string, anchorTurnId: string, prompt: string, model?: string, attachments: Array<{ path: string; image: boolean }> = [], forceFork = false, preciseTitle = false) {
    if (this.nodeSubmissions.has(threadId)) throw new Error("此会话正在提交，请勿重复发送");
    this.nodeSubmissions.add(threadId);
    try {
      await this.start();
      const turns: Array<{ id: string; status: string }> = [];
      const cursors = new Set<string>();
      let cursor: string | undefined;
      do {
        const page = await this.listTurns(threadId, cursor) as { data: typeof turns; nextCursor?: string | null };
        turns.push(...page.data);
        cursor = page.nextCursor || undefined;
        if (cursor && cursors.has(cursor)) throw new Error("读取会话轮次失败：重复分页");
        if (cursor) cursors.add(cursor);
      } while (cursor);
      const anchor = turns.find(turn => turn.id === anchorTurnId);
      if (!anchor) throw new Error("原轮次已不存在，请刷新后重新选择节点");
      if (!["completed", "interrupted", "failed", "cancelled"].includes(anchor.status)) throw new Error("该轮回复尚未结束，请完成后再继续");
      if (forceFork || turns.at(-1)?.id !== anchorTurnId) return { ...await this.forkAt(threadId, anchorTurnId, prompt, model, attachments, preciseTitle), action: "forked" as const };
      const original = await this.readThread(threadId);
      const cwd = String(original.thread.cwd || "");
      const references = /(?:^|\s)[/@][\p{L}\p{N}_]/u.test(prompt) ? composerReferences(prompt, await this.composerOptions(cwd)) : [];
      // Resume loads the existing conversation; it does not fork or roll back its history.
      await this.request("thread/resume", { threadId, excludeTurns: true, model });
      const latest = await this.request<{ data: Array<{ id: string; status: string }> }>("thread/turns/list", { threadId, sortDirection: "desc", limit: 1, itemsView: "summary" });
      if (latest.data[0]?.id !== anchorTurnId || !["completed", "interrupted", "failed", "cancelled"].includes(latest.data[0]?.status)) throw new Error("会话已更新，请刷新后从最新节点继续");
      const result = await this.request<{ turn: { id: string } }>("turn/start", { threadId, cwd, input: [...this.input(prompt, attachments, preciseTitle), ...references], model });
      return { threadId, turnId: result.turn.id, action: "continued" as const };
    } finally { this.nodeSubmissions.delete(threadId); }
  }
  respondToApproval(id: string | number, method: string, decision: Decision, extra?: Record<string, unknown>, params: Record<string, unknown> = {}): void {
    const result = method === "item/permissions/requestApproval" ? { permissions: decision === "accept" ? params.permissions : {}, scope: "turn" } :
      method === "item/tool/requestUserInput" ? { answers: decision === "accept" ? extra?.answers ?? {} : {} } :
      method === "mcpServer/elicitation/request" ? { action: decision, content: decision === "accept" ? extra?.content ?? {} : null, _meta: null } : { decision };
    this.child?.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
  }
  close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closing = true;
    this.threadHeaders.clear(); this.modelCatalog.clear(); this.composerCache.clear();
    for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(new Error("Codex App Server is closing")); }
    this.pending.clear();
    const child = this.child;
    this.child = undefined; this.ready = undefined;
    return this.closePromise = new Promise<void>((resolve) => {
      if (!child || child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
      let force: NodeJS.Timeout, deadline: NodeJS.Timeout;
      let finished = false;
      const finish = () => { if (finished) return; finished = true; clearTimeout(force); clearTimeout(deadline); child.off("exit", finish); resolve(); };
      child.once("exit", finish);
      // EOF lets the wrapped Codex process exit too, unlike killing only cmd.exe.
      child.stdin.end();
      force = setTimeout(() => {
        if (process.platform === "win32" && child.pid) {
          const killer = spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
          killer.on("error", () => { child.kill(); });
          killer.unref();
        } else child.kill("SIGKILL");
      }, 1000);
      deadline = setTimeout(finish, 2000);
    });
  }
}
