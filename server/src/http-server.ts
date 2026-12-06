import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { readFile, realpath, stat, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { extname, join, normalize, dirname, resolve, isAbsolute } from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
import type { AppServerClient, Decision } from "./app-server-client.js";
import type { ApprovalRouter } from "./approval-router.js";
import { workspaceOptions, rememberWorkspace, codexHome } from "./runtime-config.js";
import { CreationOperations } from "./creation-operations.js";
import { ThreadIndex } from "./services/thread-index.js";
import { findCodeExecutable, isCodeFile, parseLocalFileLocation } from "./code-location.js";

const mime: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const json = (res: ServerResponse, status: number, value: unknown) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(value)); };

export class WorkbenchServer {
  private server?: ReturnType<typeof createServer>;
  private creationOperations = new CreationOperations();
  private token = "";
  private port = 0;
  private cwd = "";
  private launchWorkspaces = new Set<string>();
  private sse = new Set<ServerResponse>();
  private index: ThreadIndex;
  private closed = false;
  private writes = new Set<Promise<void>>();
  private closePromise?: Promise<void>;
  private lifetime = new AbortController();
  constructor(private app: AppServerClient, private approvals: ApprovalRouter, private staticRoot: string) {
    this.index = new ThreadIndex(app);
    app.on("notification", (method: string, params: Record<string, unknown>) => {
      if (!["thread/started", "thread/updated", "thread/archived", "thread/unarchived", "thread/name/updated", "turn/started", "turn/completed", "turn/failed", "turn/cancelled"].includes(method)) return;
      const safe: Record<string, unknown> = {};
      for (const key of ["threadId", "turnId", "itemId", "status", "kind"]) if (params[key] !== undefined) safe[key] = params[key];
      this.publish({ type: "codex", method, params: safe });
    });
    approvals.on("required", (approval: { id: string; method: string; params: Record<string, unknown> }) => {
      const threadId = typeof approval.params.threadId === "string" ? approval.params.threadId : "";
      if (!threadId) return;
      void app.readThread(threadId).then((raw) => {
        const thread = (raw as { thread?: Record<string, unknown> }).thread;
        if (thread && String(thread.cwd || "").toLowerCase() === this.cwd.toLowerCase()) this.publish({ type: "approval", approval });
      }).catch(() => undefined);
    });
    approvals.on("resolved", (result) => this.publish({ type: "approval-resolved", ...result }));
    app.on("disconnected", (message) => this.publish({ type: "connection", status: "disconnected", message }));
  }
  close(): Promise<void> {
    if (this.closePromise) return this.closePromise;
    this.closed = true;
    this.lifetime.abort();
    for (const response of this.sse) response.end();
    this.sse.clear();
    this.server?.close();
    this.server?.closeAllConnections();
    return this.closePromise = new Promise(resolve => {
      const deadline = setTimeout(resolve, 500);
      void Promise.allSettled([...this.writes]).then(() => { clearTimeout(deadline); resolve(); });
    });
  }
  private revision = 0;
  private publish(event: unknown) { if (this.closed) return; this.revision++; const row = `data: ${JSON.stringify(event)}\n\n`; for (const res of this.sse) res.write(row); }
  private async validateWorkspace(cwd: string) {
    if (!/^(?:[A-Za-z]:\\|\\\\)/.test(cwd)) throw new Error("Choose an absolute Windows workspace path");
    await this.app.start();
    const threads = await this.app.listThreads({ cwd, archived: false });
    const returned = Array.isArray((threads as { data?: unknown[] }).data) ? (threads as { data: unknown[] }).data : [];
    if (returned.some((t) => String((t as Record<string, unknown>).cwd || "").toLowerCase() !== cwd.toLowerCase())) throw new Error("App Server workspace filter mismatch");
  }
  async startEmbedded(cwd: string) {
    await this.validateWorkspace(cwd);
    this.cwd = cwd;
    this.launchWorkspaces.add(cwd);
    if (!this.server) await this.listen();
  }
  async desktopRequest(path: string, method: string, body?: string) {
    if (this.closed) throw new Error("Workbench is closing");
    if (!/^\/api\//.test(path) || path.includes("#") || path.includes("\\") || path.startsWith("/api/events")) throw new Error("Invalid workbench API path");
    const base = `http://127.0.0.1:${this.port}`;
    const url = new URL(path, base);
    if (url.origin !== base) throw new Error("Invalid workbench API origin");
    const response = await fetch(url, {
      signal: this.lifetime.signal, method, headers: { authorization: `Bearer ${this.token}`, origin: base, "content-type": "application/json" },
      body: method === "GET" ? undefined : body,
    });
    const value = await response.json() as { error?: string };
    if (!response.ok) throw new Error(value.error || `HTTP ${response.status}`);
    return value;
  }
  async open(cwd: string) {
    await this.validateWorkspace(cwd);
    this.cwd = cwd;
    this.launchWorkspaces.add(cwd);
    if (!this.server) await this.listen();
    const launchUrl = `http://127.0.0.1:${this.port}/#token=${this.token}`;
    const child = spawn("cmd.exe", ["/d", "/c", "start", "", launchUrl], { detached: true, stdio: "ignore", windowsHide: false });
    child.unref();
    return { url: `http://127.0.0.1:${this.port}/`, workspace: cwd };
  }
  private async listen() {
    if (this.closed) throw new Error("Workbench is closing");
    this.token = randomBytes(32).toString("hex");
    this.server = createServer((req, res) => {
      const work = this.handle(req, res);
      if (req.method !== "GET") {
        this.writes.add(work);
        void work.finally(() => this.writes.delete(work)).catch(() => undefined);
      }
    });
    await new Promise<void>((resolve, reject) => {
      this.server!.once("error", reject);
      this.server!.listen(0, "127.0.0.1", () => {
        const addr = this.server!.address();
        if (!addr || typeof addr === "string") return reject(new Error("Could not bind loopback workbench"));
        this.port = addr.port;
        resolve();
      });
    });
  }
  private authorized(req: IncomingMessage) {
    const supplied = req.headers.authorization?.replace(/^Bearer\s+/i, "") || "";
    const a = Buffer.from(supplied), b = Buffer.from(this.token);
    return a.length === b.length && timingSafeEqual(a, b);
  }
  private async body(req: IncomingMessage, limit = 2_000_000): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > limit) throw new Error("Request body too large"); chunks.push(chunk); }
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a JSON object");
    return value as Record<string, unknown>;
  }
  private async attachments(value: unknown) {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 8) throw new Error("最多添加 8 个附件");
    let total = 0;
    const files = value.map((file: { name?: unknown; data?: unknown } | null) => {
      if (!file || typeof file.name !== "string" || typeof file.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(file.data)) throw new Error("无效附件");
      const data = Buffer.from(file.data, "base64");
      total += data.length;
      if (total > 32 * 1024 * 1024) throw new Error("附件总大小不能超过 32 MiB");
      const name = file.name.replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(-110).replace(/[ .]+$/, "") || "attachment";
      return { name, data };
    });
    if (!files.length) return [];
    const base = join(codexHome(), "node-workflow", "attachments");
    await mkdir(base, { recursive: true });
    const folder = await mkdtemp(join(base, "upload-"));
    return Promise.all(files.map(async ({ name, data }, index) => {
      const path = join(folder, `${index + 1}-${name}`);
      await writeFile(path, data, { flag: "wx" });
      return { path, image: /\.(png|jpe?g|webp|gif)$/i.test(name) };
    }));
  }
  private async requireWorkspaceThread(id: string, cwd = this.cwd) {
    const result = await this.app.readThread(id) as { thread?: Record<string, unknown> };
    if (!result.thread || String(result.thread.cwd || "").toLowerCase() !== cwd.toLowerCase()) throw new Error("Session is not in this workspace");
    return result.thread;
  }
  private async handle(req: IncomingMessage, res: ServerResponse) {
    try {
      if (req.socket.remoteAddress !== "127.0.0.1" && req.socket.remoteAddress !== "::ffff:127.0.0.1" && req.socket.remoteAddress !== "::1") return json(res, 403, { error: "Loopback only" });
      const requestCwd = this.cwd;
      const url = new URL(req.url || "/", `http://127.0.0.1:${this.port}`);
      res.setHeader("x-content-type-options", "nosniff");
      res.setHeader("referrer-policy", "no-referrer");
      res.setHeader("content-security-policy", "default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
      if (url.pathname === "/health") return json(res, 200, { ok: true, host: "127.0.0.1", workspaceOpen: Boolean(this.cwd) });
      if (url.pathname.startsWith("/api/") || url.pathname === "/api/events") {
        if (!this.authorized(req)) return json(res, 401, { error: "Unauthorized" });
        if (req.method !== "GET" && req.headers.origin !== `http://127.0.0.1:${this.port}`) return json(res, 403, { error: "Origin check failed" });
        if (url.pathname === "/api/events" && req.method === "GET") {
          res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
          res.write(`data: ${JSON.stringify({ type: "connection", status: "connected", workspace: this.cwd })}\n\n`);
          this.sse.add(res); req.on("close", () => this.sse.delete(res)); return;
        }
        if (req.method === "GET" && url.pathname === "/api/workspaces") {
          return json(res, 200, { data: await workspaceOptions(this.app) });
        }
        if (req.method === "POST" && url.pathname === "/api/workspace") {
          const { cwd } = await this.body(req);
          if (typeof cwd !== "string" || !/^[A-Za-z]:[\\/]/.test(cwd)) return json(res, 400, { error: "请输入本机工作区的绝对路径" });
          const target = await realpath(cwd);
          if (!(await stat(target)).isDirectory()) return json(res, 400, { error: "工作区必须是文件夹" });
          await this.validateWorkspace(target);
          const canvas = await this.index.canvas(target);
          await rememberWorkspace(target);
          this.cwd = target;
          this.publish({ type: "workspace-changed" });
          return json(res, 200, canvas);
        }
        const operation = url.pathname.match(/^\/api\/operations\/([a-zA-Z0-9-]+)$/);
        if (req.method === "GET" && operation) {
          const result = this.creationOperations.lookup(operation[1]);
          return json(res, result ? 200 : 404, result || { error: "未找到创建记录；服务可能已重启。请先检查会话列表，不要直接重复提交。" });
        }
        if (req.method === "GET" && url.pathname === "/api/composer-options") return json(res, 200, { data: await this.app.composerOptions(this.cwd) });
        if (req.method === "GET" && url.pathname === "/api/revision") return json(res, 200, { revision: this.revision, cwd: this.cwd });
        if (req.method === "GET" && url.pathname === "/api/approvals") {
          const pending = await Promise.all(this.approvals.list().map(async (a) => {
            if (typeof a.params.threadId !== "string") return null;
            try { const raw = await this.app.readThread(a.params.threadId) as { thread?: Record<string, unknown> }; return String(raw.thread?.cwd || "").toLowerCase() === this.cwd.toLowerCase() ? a : null; } catch { return null; }
          }));
          return json(res, 200, { approvals: pending.filter(Boolean) });
        }
        if (req.method === "GET" && url.pathname === "/api/threads") return json(res, 200, await this.index.list(this.cwd, url.searchParams.get("archived") === "true", url.searchParams.get("cursor") || undefined, url.searchParams.get("since") || undefined));
        if (req.method === "GET" && url.pathname === "/api/canvas") return json(res, 200, await this.index.canvas(this.cwd));
        if (req.method === "PUT" && url.pathname === "/api/canvas/selection") {
          const b = await this.body(req); if (b.cwd !== undefined && b.cwd !== requestCwd) return json(res, 409, { error: "工作区已切换" }); if (!Array.isArray(b.threadIds) || b.threadIds.some((x) => typeof x !== "string")) return json(res, 400, { error: "threadIds must be strings" });
          return json(res, 200, await this.index.select(requestCwd, b.threadIds as string[]));
        }
        if (req.method === "PATCH" && url.pathname === "/api/canvas/viewport") {
          const b = await this.body(req); if (![b.x, b.y, b.zoom].every((x) => typeof x === "number")) return json(res, 400, { error: "Viewport requires numeric x, y and zoom" });
          return json(res, 200, await this.index.updateViewport(this.cwd, { x: b.x as number, y: b.y as number, zoom: b.zoom as number }));
        }
        if (req.method === "PATCH" && url.pathname === "/api/canvas/viewport") {
          const b = await this.body(req); if (![b.x, b.y, b.zoom].every((x) => typeof x === "number")) return json(res, 400, { error: "Viewport requires numeric x, y and zoom" });
          return json(res, 200, await this.index.updateViewport(this.cwd, { x: b.x as number, y: b.y as number, zoom: b.zoom as number }));
        }
        if (req.method === "PATCH" && url.pathname.startsWith("/api/canvas/nodes/")) {
          const id = decodeURIComponent(url.pathname.slice("/api/canvas/nodes/".length));
          const b = await this.body(req);
          const allowed = new Set(["title", "summary", "position"]);
          if (Object.keys(b).some((k) => !allowed.has(k))) return json(res, 400, { error: "Only title, summary, or position may be edited" });
          return json(res, 200, await this.index.updateNode(this.cwd, id, b as never));
        }
        if (req.method === "GET" && url.pathname === "/api/models") {
          const threadId = url.searchParams.get("threadId");
          const thread = threadId ? await this.requireWorkspaceThread(threadId) : undefined;
          return json(res, 200, { currentModel: thread?.model, data: await this.app.models(typeof thread?.modelProvider === "string" ? thread.modelProvider : undefined) });
        }
        if (req.method === "POST" && url.pathname === "/api/canvas/arrange") return json(res, 200, await this.index.arrange(this.cwd));
        const rootRoute = url.pathname.match(/^\/api\/canvas\/roots\/([^/]+)$/);
        if (req.method === "PUT" && rootRoute) {
          return json(res, 200, await this.index.openRoot(this.cwd, decodeURIComponent(rootRoute[1])));
        }
        const desktopThreadRoute = url.pathname.match(/^\/api\/threads\/([^/]+)\/open-desktop$/);
        if (req.method === "POST" && desktopThreadRoute) {
          const threadId = decodeURIComponent(desktopThreadRoute[1]);
          if (!/^[0-9a-f-]{36}$/i.test(threadId)) return json(res, 400, { error: "无效的会话 ID" });
          await this.requireWorkspaceThread(threadId);
          const uri = "codex://threads/" + encodeURIComponent(threadId);
          const child = spawn(join(process.env.SystemRoot || "C:\\Windows", "explorer.exe"), [uri], {
            detached: true, stdio: "ignore", windowsHide: true,
          });
          await new Promise<void>((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); });
          child.unref();
          return json(res, 200, { ok: true });
        }
        const archiveRoute = url.pathname.match(/^\/api\/threads\/([^/]+)\/archive$/);
        if (req.method === "POST" && archiveRoute) {
          const threadId = decodeURIComponent(archiveRoute[1]);
          await this.requireWorkspaceThread(threadId);
          const body = await this.body(req);
          const result = await this.index.archive(this.cwd, threadId, body.entireTree === true);
          this.publish({ type: "thread-created" });
          return json(res, 200, result);
        }
        const renameRoute = url.pathname.match(/^\/api\/threads\/([^/]+)\/name$/);
        if (req.method === "PATCH" && renameRoute) {
          const threadId = decodeURIComponent(renameRoute[1]);
          const thread = await this.requireWorkspaceThread(threadId);
          const { name } = await this.body(req);
          if (thread.forkedFromId || typeof name !== "string" || !name.trim() || name.trim().length > 120) return json(res, 400, { error: "请输入 1–120 字的根会话名称" });
          await this.app.request("thread/name/set", { threadId, name: name.trim() });
          this.index.invalidate(threadId);
          return json(res, 200, { ok: true });
        }
        const modelRoute = url.pathname.match(/^\/api\/threads\/([^/]+)\/model$/);
        if (req.method === "PATCH" && modelRoute) {
          const threadId = decodeURIComponent(modelRoute[1]);
          const thread = await this.requireWorkspaceThread(threadId);
          const { model } = await this.body(req);
          const models = await this.app.models(typeof thread.modelProvider === "string" ? thread.modelProvider : undefined);
          if (!models.some((entry) => entry.model === model)) return json(res, 400, { error: "请选择该会话支持的模型" });
          await this.app.updateModel(threadId, model as string);
          return json(res, 200, { ok: true });
        }
        if (req.method === "POST" && (url.pathname === "/api/reveal" || url.pathname === "/api/open-file")) {
          const { path, mode } = await this.body(req);
          if (typeof path !== "string" || path.length > 4096) return json(res, 400, { error: "无效的本地路径" });
          if (mode !== undefined && (typeof mode !== "string" || !["editor", "default", "reveal"].includes(mode))) return json(res, 400, { error: "无效的打开方式" });
          const { path: local, line, column } = parseLocalFileLocation(path);
          if (/^[/\\]{2}/.test(local) || /["\u0000-\u001f]/.test(local) || local.replace(/^[A-Za-z]:[/\\]/, "").includes(":")) return json(res, 400, { error: "仅支持本机文件和文件夹" });
          const target = await realpath(resolve(this.cwd, local));
          if (!/^[A-Za-z]:\\/.test(target)) return json(res, 400, { error: "仅支持本机文件和文件夹" });
          const info = await stat(target);
          const folder = info.isDirectory() ? target : dirname(target);
          const openFile = url.pathname === "/api/open-file" && info.isFile() && mode !== "reveal";
          if (openFile && (mode === "editor" || mode !== "default" && (line !== undefined || isCodeFile(target)))) {
            const editor = findCodeExecutable();
            if (!editor) return json(res, 422, { error: "找不到 VS Code；请安装 VS Code 或将其加入 PATH，或右键选择默认应用" });
            const args = line !== undefined ? ["--goto", `${target}:${line}${column ? `:${column}` : ""}`] : [target];
            const child = spawn(editor, args, { windowsHide: true, stdio: "ignore" });
            await new Promise<void>((resolve, reject) => { child.once("error", reject); child.once("spawn", resolve); });
            child.unref();
            return json(res, 200, { ok: true, line, column });
          }
          const command = `Start-Process -FilePath '${target.replaceAll("'", "''")}'`;
          const child = openFile
            ? spawn(join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(command, "utf16le").toString("base64")], { windowsHide: true, stdio: "ignore" })
            : spawn(join(process.env.SystemRoot || "C:\\Windows", "explorer.exe"), [folder], { detached: true, stdio: "ignore", windowsHide: true });
          await new Promise<void>((resolve, reject) => {
            child.once("error", reject);
            if (openFile) child.once("exit", code => code === 0 ? resolve() : reject(new Error("无法使用默认应用打开文件")));
            else child.once("spawn", resolve);
          });
          child.unref();
          return json(res, 200, { ok: true });
        }
        const turns = url.pathname.match(/^\/api\/threads\/([^/]+)\/turns$/);
        const answer = url.pathname.match(/^\/api\/threads\/([^/]+)\/turns\/([^/]+)\/answer$/);
        if (req.method === "GET" && answer) {
          const threadId = decodeURIComponent(answer[1]);
          await this.requireWorkspaceThread(threadId);
          return json(res, 200, await this.index.answer(threadId, decodeURIComponent(answer[2])));
        }
        if (req.method === "GET" && turns) { const id = decodeURIComponent(turns[1]); await this.requireWorkspaceThread(id); return json(res, 200, await this.index.turns(id, url.searchParams.get("cursor") || undefined)); }
        const threadItems = url.pathname.match(/^\/api\/threads\/([^/]+)\/items$/);
        if (req.method === "GET" && threadItems) { const id = decodeURIComponent(threadItems[1]); await this.requireWorkspaceThread(id); return json(res, 200, await this.index.threadItems(id, url.searchParams.get("cursor") || undefined)); }
        const items = url.pathname.match(/^\/api\/threads\/([^/]+)\/turns\/([^/]+)\/items$/);
        if (req.method === "GET" && items) { const threadId = decodeURIComponent(items[1]); await this.requireWorkspaceThread(threadId); const turnId = decodeURIComponent(items[2]); return json(res, 200, url.searchParams.has("promptOnly") ? await this.index.turnItems(threadId, turnId) : await this.index.items(threadId, turnId, url.searchParams.get("cursor") || undefined)); }
        if (req.method === "POST" && url.pathname === "/api/threads") {
          const b = await this.body(req, 46_000_000); const prompt = (typeof b.prompt === "string" ? b.prompt.trim() : "") || (Array.isArray(b.attachments) && b.attachments.length ? "请查看随附的文件。" : "");
          if (!prompt || prompt.length > 20_000) return json(res, 400, { error: "Prompt must be 1–20,000 characters" });
          if (b.cwd !== undefined && b.cwd !== requestCwd) return json(res, 409, { error: "工作区已切换，请回到原工作区检查任务" });
          const fingerprint = createHash("sha256").update(JSON.stringify(b)).digest("hex");
          const result = await this.creationOperations.run(b.requestId, requestCwd, fingerprint, async () => {
            const result = await this.app.startRoot(requestCwd, prompt, typeof b.model === "string" ? b.model : undefined, await this.attachments(b.attachments), b.titleMode === "precise");
            this.index.invalidate(result.threadId); this.publish({ type: "thread-created", ...result }); return result;
          });
          return json(res, 202, result);
        }
        const nodeMessage = url.pathname.match(/^\/api\/threads\/([^/]+)\/messages$/);
        if (req.method === "POST" && nodeMessage) {
          const threadId = decodeURIComponent(nodeMessage[1]); await this.requireWorkspaceThread(threadId, requestCwd);
          const b = await this.body(req, 46_000_000);
          const prompt = (typeof b.prompt === "string" ? b.prompt.trim() : "") || (Array.isArray(b.attachments) && b.attachments.length ? "请查看随附的文件。" : "");
          const turnId = typeof b.turnId === "string" ? b.turnId : "";
          if (!prompt || prompt.length > 20_000 || !turnId || (b.forceFork !== undefined && typeof b.forceFork !== "boolean")) return json(res, 400, { error: "A prompt, anchor turn and valid branch mode are required" });
          if (b.cwd !== undefined && b.cwd !== requestCwd) return json(res, 409, { error: "工作区已切换，请回到原工作区检查任务" });
          const fingerprint = createHash("sha256").update(threadId + JSON.stringify(b)).digest("hex");
          const result = await this.creationOperations.run(b.requestId, requestCwd, fingerprint, async () => {
            const result = await this.app.sendFromNode(threadId, turnId, prompt, typeof b.model === "string" ? b.model : undefined, await this.attachments(b.attachments), b.forceFork === true, b.titleMode === "precise");
            this.index.invalidate(threadId); this.index.invalidate(result.threadId);
            this.publish({ type: result.action === "continued" ? "thread-updated" : "thread-created", ...result }); return result;
          });
          return json(res, 202, result);
        }
        const fork = url.pathname.match(/^\/api\/threads\/([^/]+)\/forks$/);
        if (req.method === "POST" && fork) {
          const threadId = decodeURIComponent(fork[1]); await this.requireWorkspaceThread(threadId);
          const b = await this.body(req, 46_000_000); const prompt = (typeof b.prompt === "string" ? b.prompt.trim() : "") || (Array.isArray(b.attachments) && b.attachments.length ? "请查看随附的文件。" : ""); const turnId = typeof b.turnId === "string" ? b.turnId : "";
          if (!prompt || prompt.length > 20_000 || !turnId) return json(res, 400, { error: "A prompt and anchor turn are required" });
          const result = await this.app.forkAt(threadId, turnId, prompt, typeof b.model === "string" ? b.model : undefined, await this.attachments(b.attachments)); this.index.invalidate(result.threadId); this.publish({ type: "thread-created", parentThreadId: threadId, parentTurnId: turnId, ...result }); return json(res, 202, result);
        }
        const approval = url.pathname.match(/^\/api\/approvals\/([^/]+)$/);
        if (req.method === "POST" && approval) {
          const b = await this.body(req); const decision = b.decision;
          if (!["accept", "acceptForSession", "decline", "cancel"].includes(String(decision))) return json(res, 400, { error: "Invalid approval decision" });
          const extra = { ...(b.answers && typeof b.answers === "object" ? { answers: b.answers } : {}), ...(b.content && typeof b.content === "object" ? { content: b.content } : {}) };
          this.approvals.respond(decodeURIComponent(approval[1]), decision as Decision, extra); return json(res, 200, { ok: true });
        }
        return json(res, 404, { error: "Not found" });
      }
      const rel = normalize(url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, ""));
      if (rel.startsWith("..")) return json(res, 400, { error: "Invalid path" });
      let path = join(this.staticRoot, rel);
      try { await stat(path); } catch { path = join(this.staticRoot, "index.html"); }
      const data = await readFile(path);
      res.writeHead(200, { "content-type": mime[extname(path)] || "application/octet-stream", "cache-control": extname(path) === ".html" ? "no-store" : "public, max-age=31536000, immutable" }); res.end(data);
    } catch (error) { json(res, 500, { error: error instanceof Error ? error.message : "Internal error" }); }
  }
}
