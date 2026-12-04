import { useCallback, useEffect, useRef, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { api, embedded } from "./api.js";
import type { ApprovalEvent, CanvasResponse, GraphNode } from "./types.js";
import WorkflowCanvas from "./graph/WorkflowCanvas.js";
import SessionPicker from "./panels/SessionPicker.js";
import ConversationPanel from "./panels/ConversationPanel.js";
import Composer from "./panels/Composer.js";
import ApprovalPanel from "./panels/ApprovalPanel.js";
import LoadingScreen from "./panels/LoadingScreen.js";
import { readPreference, savePreference } from "./preferences.js";

function SidebarGrip({ side }: { side: "left" | "right" }) {
  return <div className="sidebar-grip" onPointerDown={(event) => {
    if (event.button !== 0) return;
    const grip = event.currentTarget;
    const panel = grip.parentElement!;
    const start = event.clientX;
    const width = panel.getBoundingClientRect().width;
    const sibling = panel.parentElement?.querySelector(side === "left" ? ".right-column" : ".left-column");
    const limit = Math.max(180, (panel.parentElement?.clientWidth || window.innerWidth) - (sibling?.clientWidth || 0) - 240);
    panel.classList.add("resizing-sidebar");
    grip.setPointerCapture(event.pointerId);
    grip.onpointermove = (move) => panel.style.setProperty("--sidebar-width", Math.min(limit, Math.max(180, width + (move.clientX - start) * (side === "left" ? 1 : -1))) + "px");
    grip.onlostpointercapture = () => {
      grip.onpointermove = null;
      panel.classList.remove("resizing-sidebar");
    };
  }} />;
}

type Model = { model: string; displayName: string };

function Workbench() {
  const [loading, setLoading] = useState<{ phase: string; error?: string } | null>({ phase: "正在连接服务，读取会话…" });
  const retryLoading = useRef<() => void>(() => undefined);
  const loadingOperation = useRef(0);
  const foregroundPending = useRef(0);
  const queuedRefresh = useRef(false);
  const foreground = useCallback(async <T,>(phase: string, action: () => Promise<T>): Promise<T> => {
    const operation = ++loadingOperation.current;
    foregroundPending.current = operation;
    setLoading({ phase });
    retryLoading.current = () => { void foreground(phase, action).catch(() => undefined); };
    let timer: number | undefined;
    try {
      const result = await Promise.race([action(), new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error("服务响应超时，请重试。")), 65000);
      })]);
      if (operation === loadingOperation.current) setLoading(null);
      return result;
    } catch (error) {
      if (operation === loadingOperation.current) { loadingOperation.current++; refreshRevision.current++; setLoading({ phase, error: error instanceof Error ? error.message : "加载失败" }); }
      throw error;
    } finally { if (timer) clearTimeout(timer); if (foregroundPending.current === operation) { foregroundPending.current = 0; if (queuedRefresh.current) { queuedRefresh.current = false; void refresh(); } } }
  }, []);
  const [data, setData] = useState<CanvasResponse>(); const [selected, setSelected] = useState(""); const [composer, setComposer] = useState<{ target?: GraphNode; initial?: string; forceFork?: boolean } | null>(null);
  const [approvals, setApprovals] = useState<ApprovalEvent[]>([]); const [status, setStatus] = useState("正在连接"); const [error, setError] = useState(""); const [pickerOpen, setPickerOpen] = useState(true); const [conversationOpen, setConversationOpen] = useState(true);
  const moveTimers = useRef(new Map<string, number>()); const viewportTimer = useRef<number | undefined>(undefined); const refreshTimer = useRef<number | undefined>(undefined);
  const graph = data?.graph; const node = graph?.nodes.find((n) => n.id === selected); const selectedIds = data?.canvas.threadIds || [];
  const [catalog, setCatalog] = useState<Model[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [chosenModel, setChosenModel] = useState("");
  const [threadModels, setThreadModels] = useState<Model[]>([]);
  const [modelsByThread, setModelsByThread] = useState<Record<string, string>>({});
  const threadModel = modelsByThread[node?.data.threadId || ""] || "";
  const [modelFeedback, setModelFeedback] = useState("");
  const [savingModel, setSavingModel] = useState(false);
  const threadId = node?.data.threadId;
  const preferenceKey = data?.canvas.cwd ? "node-workflow-model:" + data.canvas.cwd.toLowerCase() : "";
  useEffect(() => { if (preferenceKey) setChosenModel(readPreference(preferenceKey)); }, [preferenceKey]);
  useEffect(() => {
    if (!threadId) return;
    const controller = new AbortController();
    setThreadModels([]); setModelFeedback("");
    void api<{ data: Model[]; currentModel?: string }>(`/api/models?threadId=${encodeURIComponent(threadId)}`, { signal: controller.signal })
      .then(({ data, currentModel }) => {
        if (controller.signal.aborted) return;
        setThreadModels(data);
        if (currentModel) setModelsByThread((previous) => previous[threadId] ? previous : { ...previous, [threadId]: currentModel });
      })
      .catch((e: Error) => { if (!controller.signal.aborted) setModelFeedback(e.message); });
    return () => controller.abort();
  }, [threadId]);
  async function applyModel() {
    if (!threadId || !threadModel || savingModel) return;
    setSavingModel(true);
    setModelFeedback("");
    try {
      await api(`/api/threads/${encodeURIComponent(threadId)}/model`, { method: "PATCH", body: JSON.stringify({ model: threadModel }) });
      setModelFeedback("已应用到该会话的后续回复");
    } catch (e) { setModelFeedback(e instanceof Error ? e.message : "模型切换失败"); }
    finally { setSavingModel(false); }
  }
  const arrangingRef = useRef(false);
  const refreshRevision = useRef(0);
  const [layoutRevision, setLayoutRevision] = useState(0);
  const refreshRequest = useRef<{ revision: number; promise: Promise<void> } | undefined>(undefined);
  const refresh = useCallback(async (throwError = false) => {
    if (arrangingRef.current) { queuedRefresh.current = true; return; }
    if (!throwError && foregroundPending.current) { queuedRefresh.current = true; return; }
    const existing = refreshRequest.current;
    if (existing && existing.revision === refreshRevision.current) return throwError ? existing.promise : existing.promise.catch(() => undefined);
    const revision = ++refreshRevision.current;
    const promise = (async () => {
      try {
        const next = await api<CanvasResponse>("/api/canvas");
        if (revision !== refreshRevision.current || arrangingRef.current) return;
        setData(next); setStatus("已连接"); setError("");
        setSelected(id => next.graph.nodes.some(n => n.id === id) ? id : "");
      } catch (error) {
        if (revision !== refreshRevision.current) return;
        setError(error instanceof Error ? error.message : "读取画布失败"); setStatus("连接异常");
        throw error;
      } finally { if (refreshRequest.current?.revision === revision) refreshRequest.current = undefined; }
    })();
    refreshRequest.current = { revision, promise };
    return throwError ? promise : promise.catch(() => undefined);
  }, []);
  useEffect(() => { void foreground("正在连接服务，读取会话…", () => refresh(true)).catch(() => undefined); void api<{ data: Model[] }>("/api/models").then(({ data }) => setCatalog(data)).catch((e: Error) => setCatalogError(e.message)); void api<{ approvals: ApprovalEvent[] }>("/api/approvals").then((r) => setApprovals(r.approvals)).catch(() => undefined); return () => { if (refreshTimer.current) clearTimeout(refreshTimer.current); }; }, []);
  useEffect(() => {
    if (embedded) {
      let disposed = false;
      let timer: number | undefined;
      let previous: number | undefined;
      let polling = false;
      async function poll() {
        if (disposed || polling) return;
        if (timer) clearTimeout(timer);
        if (document.visibilityState !== "visible") { timer = window.setTimeout(() => void poll(), 15000); return; }
        polling = true;
        try {
          const { revision } = await api<{ revision: number }>("/api/revision");
          if (disposed) return;
          if (previous === undefined) previous = revision;
          else if (revision !== previous) {
            previous = revision;
            window.dispatchEvent(new Event("workflow-threads-changed"));
            await refresh();
            const result = await api<{ approvals: ApprovalEvent[] }>("/api/approvals");
            if (!disposed) setApprovals(result.approvals);
          }
        } catch { if (!disposed) setStatus("连接异常"); }
        finally { polling = false; if (!disposed) timer = window.setTimeout(() => void poll(), 2000); }
      }
      const resumePoll = () => { if (document.visibilityState === "visible") void poll(); };
      document.addEventListener("visibilitychange", resumePoll);
      void poll();
      return () => { disposed = true; document.removeEventListener("visibilitychange", resumePoll); if (timer) clearTimeout(timer); };
    }
    const controller = new AbortController();
    void (async () => { try {
      const res = await fetch("/api/events", { headers: { authorization: `Bearer ${sessionStorage.getItem("node-workflow-token") || ""}` }, signal: controller.signal });
      if (!res.body) return; const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = "";
      while (true) { const { value, done } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }); const parts = buffer.split("\n\n"); buffer = parts.pop() || "";
        for (const part of parts) { const line = part.split("\n").find((x) => x.startsWith("data: ")); if (!line) continue; const e = JSON.parse(line.slice(6)) as Record<string, unknown>;
          if (e.type === "workspace-changed") { if (!foregroundPending.current) void refresh(); continue; }
          if (e.type === "connection") setStatus(String(e.status || "已连接"));
          if (e.type === "approval") setApprovals((v) => [...v, e.approval as ApprovalEvent]);
          if (e.type === "approval-resolved") setApprovals((v) => v.filter((x) => x.id !== String(e.id)));
          if (e.type === "codex" || e.type === "thread-created") { window.dispatchEvent(new CustomEvent("workflow-threads-changed", { detail: { threadId: (e.params as { threadId?: string } | undefined)?.threadId } })); if (refreshTimer.current) clearTimeout(refreshTimer.current); refreshTimer.current = window.setTimeout(() => void refresh(), 450); }
        }
      }
    } catch { if (!controller.signal.aborted) setStatus("事件通道断开"); } })(); return () => controller.abort();
  }, [refresh]);
  useEffect(() => { const reload = () => { void refresh(); }; window.addEventListener("workflow-external-changed", reload); return () => window.removeEventListener("workflow-external-changed", reload); }, [refresh]);
  const [focusRequest, setFocusRequest] = useState<{ id: string }>();
  async function changeSelectionWork(ids: string[], focusRoot?: string) { const operation = loadingOperation.current; refreshRevision.current++; const result = await api<CanvasResponse>("/api/canvas/selection", { method: "PUT", body: JSON.stringify({ threadIds: ids }) }); if (operation !== loadingOperation.current) return; refreshRevision.current++; setData(result); setSelected("");
    const first = result.graph.nodes.find((node) => node.data.threadId === focusRoot && node.data.turnIndex === 0);
    setFocusRequest(first ? { id: first.id } : undefined);
  }
  async function changeSelection(ids: string[], focusRoot?: string) { return foreground("正在读取所选会话树…", () => changeSelectionWork(ids, focusRoot)); }
  const move = useCallback((id: string, x: number, y: number) => { const prev = moveTimers.current.get(id); if (prev) clearTimeout(prev); moveTimers.current.set(id, window.setTimeout(() => { void api(`/api/canvas/nodes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ position: { x, y } }) }); }, 250)); }, []);
  const saveViewport = useCallback((x: number, y: number, zoom: number) => { if (viewportTimer.current) clearTimeout(viewportTimer.current); viewportTimer.current = window.setTimeout(() => void api("/api/canvas/viewport", { method: "PATCH", body: JSON.stringify({ x, y, zoom }) }), 400); }, []);
  const [rootRevision, setRootRevision] = useState(0);
  async function submit(prompt: string, target?: GraphNode, files: File[] = [], forceFork = false) {
    const attachments = await Promise.all(files.map((file) => new Promise<{ name: string; data: string }>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("无法读取附件：" + file.name));
      reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(",")[1] || "" });
      reader.readAsDataURL(file);
    })));
    const model = catalog.some((entry) => entry.model === chosenModel) ? chosenModel : undefined;
    const result = target ? await api<{ threadId: string; action?: string }>(`/api/threads/${encodeURIComponent(target.data.threadId)}/messages`, { method: "POST", body: JSON.stringify({ turnId: target.id, prompt, model, attachments, forceFork }) }) : await api<{ threadId: string; action?: string }>("/api/threads", { method: "POST", body: JSON.stringify({ prompt, model, attachments }) });
    await changeSelection(target ? [...new Set([...selectedIds, result.threadId])] : [result.threadId]); setRootRevision((value) => value + 1); setStatus(result.action === "continued" ? "已在原会话继续回复" : "新会话已启动");
  }
  async function decide(id: string, decision: string, extra: Record<string, unknown> = {}) { await api(`/api/approvals/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ decision, ...extra }) }); }
  const [arranging, setArranging] = useState(false);
  async function arrange() {
    if (arrangingRef.current) return;
    arrangingRef.current = true;
    refreshRevision.current++;
    for (const timer of moveTimers.current.values()) clearTimeout(timer);
    moveTimers.current.clear();
    setArranging(true);
    try { setData(await api<CanvasResponse>("/api/canvas/arrange", { method: "POST" })); setLayoutRevision((value) => value + 1); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "自动排布失败"); }
    finally { arrangingRef.current = false; setArranging(false); if (queuedRefresh.current && !foregroundPending.current) { queuedRefresh.current = false; void refresh(); } }
  }
  const onFork = useCallback((id: string) => { const found = graph?.nodes.find((n) => n.id === id); if (found) setComposer({ target: found }); }, [graph]);
  const [switching, setSwitching] = useState(false);
  const [workspaces, setWorkspaces] = useState<Array<{ cwd: string; name: string }>>([]);
  const workspaceRequest = useRef<Promise<void> | undefined>(undefined);
  const loadWorkspaces = useCallback(() => {
    if (workspaceRequest.current) return workspaceRequest.current;
    const request = api<{ data: Array<{ cwd: string; name: string }> }>("/api/workspaces")
      .then(({ data }) => setWorkspaces(data))
      .catch((e: Error) => setError("读取 Codex 工作区失败：" + e.message))
      .finally(() => { if (workspaceRequest.current === request) workspaceRequest.current = undefined; });
    workspaceRequest.current = request;
    return request;
  }, []);
  useEffect(() => {
    const reload = () => { if (document.visibilityState === "visible") void loadWorkspaces(); };
    void loadWorkspaces();
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", reload);
    return () => { window.removeEventListener("focus", reload); document.removeEventListener("visibilitychange", reload); };
  }, [loadWorkspaces]);
  async function switchWorkspaceWork(cwd: string) {
    if (!cwd || cwd === data?.canvas.cwd) return;
    const operation = loadingOperation.current;
    setSwitching(true);
    refreshRevision.current++;
    try {
      const result = await api<CanvasResponse>("/api/workspace", { method: "POST", body: JSON.stringify({ cwd }) });
      if (operation !== loadingOperation.current) return;
      refreshRevision.current++;
      setData(result); setSelected(""); setComposer(null); setApprovals([]);
      setRootRevision((value) => value + 1); setSwitching(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "切换工作区失败");
      setSwitching(false);
      throw e;
    }
  }
  async function switchWorkspace(cwd: string) { if (!cwd || cwd === data?.canvas.cwd) return; await foreground("正在切换工作区，读取画布…", () => switchWorkspaceWork(cwd)).catch(() => undefined); }
  return <main className="app-shell"><header className="topbar"><div className="workbench-title">Node Workflow</div><div className="top-actions"><select className="workspace-switch" onFocus={() => void loadWorkspaces()} onPointerDown={() => void loadWorkspaces()} aria-label="切换工作区" disabled={switching || !workspaces.length} value={workspaces.find((item) => item.cwd.toLowerCase() === data?.canvas.cwd.toLowerCase())?.cwd || ""} onChange={(event) => void switchWorkspace(event.target.value)}><option value="">切换工作区</option>{workspaces.map(({ cwd, name }) => <option key={cwd} title={cwd} value={cwd}>{name}</option>)}</select><label className="model-picker">模型 <select value={catalog.some((entry) => entry.model === chosenModel) ? chosenModel : ""} onChange={(e) => { setChosenModel(e.target.value); if (preferenceKey) savePreference(preferenceKey, e.target.value); }}><option value="">{catalogError ? "模型列表加载失败" : "使用默认模型"}</option>{catalog.map((entry) => <option key={entry.model} value={entry.model}>{entry.displayName || entry.model}</option>)}</select></label><span className={`connection ${status === "已连接" ? "online" : ""}`}><i />{status}</span><button className="new-root" onClick={() => setComposer({})}><span>＋</span> 新建根会话</button></div></header>
    <div className="workspace"><div className={`left-column ${pickerOpen ? "" : "collapsed"}`}>{pickerOpen && <SidebarGrip side="left" />}{pickerOpen && <SessionPicker workspacePending={switching} selectedThreadId={node?.data.threadId} selected={selectedIds} revision={rootRevision} onChange={changeSelection} onRenamed={refresh} />}<button className="collapse-picker" onClick={() => setPickerOpen(!pickerOpen)} aria-expanded={pickerOpen} aria-label={pickerOpen ? "收起会话栏" : "展开会话栏"} title={pickerOpen ? "收起会话栏" : "展开会话栏"}>{pickerOpen ? "‹" : "›"}</button></div>
      <section className="center-column"><div className="canvas-toolbar"><div><h1>对话地图 <small>{graph?.nodes.length || 0} 个节点</small></h1></div><div className="toolbar-tools"><span className="branch-legend"><i />真实分支</span><span className="line-legend" /><button onClick={() => void refresh()} title="刷新">↻</button></div></div>{graph?.uncertain.length ? <div className="notice">有 {graph.uncertain.length} 个会话的祖先关系无法确认，已作为独立根显示。</div> : null}{error && <div className="notice error">{error}</div>}
        <div className="canvas-area">{graph ? <WorkflowCanvas layoutRevision={layoutRevision} focusRequest={focusRequest} graph={graph} selected={selected} viewport={data?.canvas.viewport} onSelect={setSelected} onMove={move} onViewport={saveViewport} onFork={onFork} onArrange={arrange} arranging={arranging} /> : <div className="loading canvas-loading">正在读取会话…</div>}{graph && !graph.nodes.length && !loading && <div className="canvas-empty"><div className="empty-symbol">✳</div><h2>先选几段对话</h2><p>从左侧加入会话，或开启一个新的根会话。</p><button className="primary-button" onClick={() => setComposer({})}>开启新方向 ↗</button></div>}{loading && <LoadingScreen phase={loading.phase} error={loading.error} onRetry={() => retryLoading.current()} />}</div>
      </section><aside className={`right-column ${conversationOpen ? "" : "collapsed"}`}>{conversationOpen && <SidebarGrip side="right" />}{conversationOpen && <div className="thread-model"><select aria-label="当前会话后续模型" value={threadModel} onChange={(e) => setModelsByThread((previous) => ({ ...previous, [threadId || ""]: e.target.value }))} disabled={savingModel || !threadId}><option value="">选择后续回复模型</option>{threadModels.map((entry) => <option key={entry.model} value={entry.model}>{entry.displayName || entry.model}</option>)}</select><button disabled={!threadId || !threadModel || savingModel} onClick={() => void applyModel()}>应用到当前会话</button>{modelFeedback && <small role="status">{modelFeedback}</small>}</div>}{conversationOpen && <ConversationPanel pending={Boolean(loading && !loading.error)} node={node} onSave={async (id, patch) => { await api(`/api/canvas/nodes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }); await refresh(); }} onEditPrompt={(n, prompt) => setComposer({ target: n.data.turnIndex > 0 ? graph?.nodes.find((x) => x.data.threadId === n.data.threadId && x.data.turnIndex === n.data.turnIndex - 1) : undefined, initial: prompt, forceFork: true })} />}<button className="collapse-conversation" onClick={() => setConversationOpen(!conversationOpen)} aria-expanded={conversationOpen} aria-label={conversationOpen ? "收起对话栏" : "展开对话栏"} title={conversationOpen ? "收起对话栏" : "展开对话栏"}>{conversationOpen ? "›" : "‹"}</button></aside>
    </div><ApprovalPanel approvals={approvals} onDecide={(id, decision, extra) => void decide(id, decision, extra)} />{composer && <Composer target={composer.target} initial={composer.initial} initialForceFork={composer.forceFork} onClose={() => setComposer(null)} onSubmit={submit} />}</main>;
}
export default function App() { return <ReactFlowProvider><Workbench /></ReactFlowProvider>; }
