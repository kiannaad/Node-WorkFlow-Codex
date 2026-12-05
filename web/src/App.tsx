import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { api, embedded } from "./api.js";
import type { ApprovalEvent, CanvasResponse, GraphNode } from "./types.js";
import WorkflowCanvas from "./graph/WorkflowCanvas.js";
import { rootFocusNode } from "./graph/root-focus.js";
import SessionPicker from "./panels/SessionPicker.js";
import SkeletonContent from "./panels/SkeletonContent.js";
import GuidePanel from "./panels/GuidePanel.js";
import { creationRequestId, paintPendingNode, pendingPosition, withPendingCreations, type PendingCreation, type CreationResult } from "./pending-creations.js";
const ConversationPanel = lazy(() => import("./panels/ConversationPanel.js"));
const Composer = lazy(() => import("./panels/Composer.js"));
const ApprovalPanel = lazy(() => import("./panels/ApprovalPanel.js"));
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
  const [guideOpen, setGuideOpen] = useState(false);
  const closeGuide = useCallback(() => setGuideOpen(false), []);
  const [data, setData] = useState<CanvasResponse>(); const [selected, setSelected] = useState(""); const [composer, setComposer] = useState<{ target?: GraphNode; initial?: string; forceFork?: boolean } | null>(null);
  const [approvals, setApprovals] = useState<ApprovalEvent[]>([]); const [status, setStatus] = useState("正在连接"); const [error, setError] = useState(""); const [pickerOpen, setPickerOpen] = useState(true); const [conversationOpen, setConversationOpen] = useState(true);
  const moveTimers = useRef(new Map<string, number>()); const viewportTimer = useRef<number | undefined>(undefined); const refreshTimer = useRef<number | undefined>(undefined);
  const [creations, setCreations] = useState<PendingCreation[]>([]);
  const creationsRef = useRef(creations); creationsRef.current = creations;
  const workspaceRef = useRef(data?.canvas.cwd); workspaceRef.current = data?.canvas.cwd;
  const selectedRef = useRef(selected); selectedRef.current = selected;
  const selectedIds = data?.canvas.threadIds || [];
  const selectionRef = useRef(selectedIds);
  useEffect(() => { selectionRef.current = selectedIds; }, [data?.canvas.threadIds]);
  const [titleMode, setTitleMode] = useState<"question" | "precise">("question");
  const titleModeKey = data?.canvas.cwd ? "node-workflow-title-mode:" + data.canvas.cwd.toLowerCase() : "";
  useEffect(() => { if (titleModeKey) setTitleMode(readPreference(titleModeKey) === "precise" ? "precise" : "question"); }, [titleModeKey]);
  const graph = useMemo(() => withPendingCreations(data?.graph, creations, data?.canvas.cwd), [data?.graph, creations, data?.canvas.cwd]);
  const node = graph?.nodes.find(n => n.id === selected && !n.data.pending);
  const selectedCreation = creations.find(task => `pending:${task.id}` === selected && task.cwd === data?.canvas.cwd);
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
  const selectionQueue = useRef<Promise<void>>(Promise.resolve());
  function enqueueSelection<T>(work: () => Promise<T>): Promise<T> {
    const next = selectionQueue.current.then(work);
    selectionQueue.current = next.then(() => undefined, () => undefined);
    return next;
  }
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
        setSelected(id => next.graph.nodes.some(n => n.id === id) || id.startsWith("pending:") ? id : "");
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
  const [focusRequest, setFocusRequest] = useState<{ id: string; immediate?: boolean }>();
  async function changeSelectionWork(ids: string[], focusRoot?: string, end: "head" | "tail" = "head", selectFocus = false) { const operation = loadingOperation.current; refreshRevision.current++; const result = await enqueueSelection(async () => { const result = await api<CanvasResponse>("/api/canvas/selection", { method: "PUT", body: JSON.stringify({ threadIds: ids, cwd: workspaceRef.current }) }); selectionRef.current = result.canvas.threadIds; return result; }); if (operation !== loadingOperation.current) return; refreshRevision.current++; setData(result);
    const focused = focusRoot ? rootFocusNode(result.graph, focusRoot, end) : undefined;
    setSelected(selectFocus && focused ? focused.id : "");
    setFocusRequest(focused ? { id: focused.id } : undefined);
  }
  async function changeSelection(ids: string[], focusRoot?: string) { return foreground("正在读取所选会话树…", () => changeSelectionWork(ids, focusRoot)); }
  async function locateRoot(rootId: string, members: string[], end: "head" | "tail") {
    if (graph && members.every(id => selectedIds.includes(id))) {
      const focused = rootFocusNode(graph, rootId, end);
      if (focused) { setSelected(focused.id); setFocusRequest({ id: focused.id }); return; }
    }
    const ids = [...new Set([...selectedIds, ...members])];
    await foreground("正在定位根会话…", () => changeSelectionWork(ids, rootId, end, true));
  }
  const move = useCallback((id: string, x: number, y: number) => { if (id.startsWith("pending:")) { setCreations(tasks => tasks.map(task => `pending:${task.id}` === id ? { ...task, position: { x, y } } : task)); return; } const prev = moveTimers.current.get(id); if (prev) clearTimeout(prev); moveTimers.current.set(id, window.setTimeout(() => { void api(`/api/canvas/nodes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ position: { x, y } }) }); }, 250)); }, []);
  const saveViewport = useCallback((x: number, y: number, zoom: number) => { if (viewportTimer.current) clearTimeout(viewportTimer.current); viewportTimer.current = window.setTimeout(() => void api("/api/canvas/viewport", { method: "PATCH", body: JSON.stringify({ x, y, zoom }) }), 400); }, []);
  const [rootRevision, setRootRevision] = useState(0);
  function updateCreation(id: string, patch: Partial<PendingCreation>) { setCreations(tasks => tasks.map(task => task.id === id ? { ...task, ...patch } : task)); }
  async function syncCreation(task: PendingCreation, result: CreationResult) {
    updateCreation(task.id, { stage: "syncing", result, error: undefined });
    setRootRevision(value => value + 1);
    if (workspaceRef.current !== task.cwd) return;
    refreshRevision.current++;
    const next = await enqueueSelection(async () => {
      if (workspaceRef.current !== task.cwd) throw new Error("请回到原工作区同步创建结果");
      const next = await api<CanvasResponse>("/api/canvas/selection", { method: "PUT", body: JSON.stringify({ cwd: task.cwd, threadIds: [...new Set([...selectionRef.current, result.threadId])] }) });
      if (workspaceRef.current === task.cwd) selectionRef.current = next.canvas.threadIds;
      return next;
    });
    if (workspaceRef.current !== task.cwd) return;
    if (!next.graph.nodes.some(n => n.id === result.turnId)) throw new Error("对话已创建，节点尚未同步，请检查结果；不会重复创建。");
    refreshRevision.current++; setData(next);
    setCreations(tasks => tasks.filter(item => item.id !== task.id));
    if (selectedRef.current === `pending:${task.id}`) { setSelected(result.turnId); setFocusRequest({ id: result.turnId }); }
    setStatus(result.action === "continued" ? "已在原会话继续回复" : "新会话已启动");
  }
  async function checkCreation(id: string) {
    const task = creationsRef.current.find(task => `pending:${task.id}` === id);
    if (!task) return;
    try {
      const operation = task.result ? { status: "completed", result: task.result } : await api<{ status: string; result?: CreationResult; error?: string }>(`/api/operations/${task.id}`);
      if (operation.status === "completed" && operation.result) await syncCreation(task, operation.result);
      else updateCreation(task.id, { stage: "error", error: operation.status === "pending" ? "后台仍在处理，请稍后再次检查；无需重复发送。" : operation.error || "创建未完成，请先检查会话列表。" });
    } catch (e) { updateCreation(task.id, { stage: "error", error: e instanceof Error ? e.message : "检查失败" }); }
  }
  useEffect(() => {
    for (const task of creationsRef.current) if (task.cwd === data?.canvas.cwd && task.result) void checkCreation(`pending:${task.id}`);
  }, [data?.canvas.cwd]);
  async function processCreation(task: PendingCreation) {
    try {
      // Give React and the canvas a paint before reading files or dispatching MCP work.
      await paintPendingNode(task.id);
      updateCreation(task.id, { stage: "creating" });
      const attachments = await Promise.all(task.files.map(file => new Promise<{ name: string; data: string }>((resolve, reject) => {
        const reader = new FileReader(); reader.onerror = () => reject(new Error("无法读取附件：" + file.name));
        reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(",")[1] || "" }); reader.readAsDataURL(file);
      })));
      const path = task.target ? `/api/threads/${encodeURIComponent(task.target.data.threadId)}/messages` : "/api/threads";
      const result = await api<CreationResult>(path, { method: "POST", body: JSON.stringify({ requestId: task.id, cwd: task.cwd, turnId: task.target?.id, prompt: task.prompt, model: task.model, attachments, forceFork: task.forceFork, titleMode: task.titleMode }) });
      await syncCreation(task, result);
    } catch (e) { updateCreation(task.id, { stage: "error", error: (e instanceof Error ? e.message : "创建结果未确认") + "；可检查结果，避免重复提交。" }); }
  }
  async function submit(prompt: string, target?: GraphNode, files: File[] = [], forceFork = false) {
    const cwd = data?.canvas.cwd;
    if (!cwd || !graph) throw new Error("工作区尚未准备好，请稍后发送");
    const task: PendingCreation = { id: creationRequestId(), cwd, prompt, target, files, forceFork, titleMode, stage: "queued", position: pendingPosition(graph, target), model: catalog.some(entry => entry.model === chosenModel) ? chosenModel : undefined };
    setCreations(tasks => [...tasks, task]); setSelected(`pending:${task.id}`); setFocusRequest({ id: `pending:${task.id}`, immediate: true });
    void processCreation(task);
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
  return <main className="app-shell"><header className="topbar"><div className="workbench-title">Node Workflow</div><button className="guide-open" type="button" onClick={() => setGuideOpen(true)}>使用说明</button><div className="top-actions"><select className="workspace-switch" onFocus={() => void loadWorkspaces()} onPointerDown={() => void loadWorkspaces()} aria-label="切换工作区" disabled={switching || !workspaces.length} value={workspaces.find((item) => item.cwd.toLowerCase() === data?.canvas.cwd.toLowerCase())?.cwd || workspaces[0]?.cwd || ""} onChange={(event) => void switchWorkspace(event.target.value)}>{workspaces.map(({ cwd, name }) => <option key={cwd} title={cwd} value={cwd}>{name}</option>)}</select><button className="title-mode-help workspace-help" type="button" aria-label="工作区切换说明" data-tooltip="这里列出 Codex Desktop 已有的工作区。选择后，左侧根会话和中间画布切换到该工作区；不会创建新工作区，也不会修改其它工作区的会话。">?</button><label className="model-picker">模型 <select value={catalog.some((entry) => entry.model === chosenModel) ? chosenModel : ""} onChange={(e) => { setChosenModel(e.target.value); if (preferenceKey) savePreference(preferenceKey, e.target.value); }}><option value="">{catalogError ? "模型列表加载失败" : "使用默认模型"}</option>{catalog.map((entry) => <option key={entry.model} value={entry.model}>{entry.displayName || entry.model}</option>)}</select></label><span className={`connection ${status === "已连接" ? "online" : ""}`}><i />{status}</span><button className="new-root" onClick={() => setComposer({})}><span>＋</span> 新建根会话</button></div></header>
    <div className="workspace"><div className={`left-column ${pickerOpen ? "" : "collapsed"}`}>{pickerOpen && <SidebarGrip side="left" />}{pickerOpen && <SessionPicker workspacePending={switching} selectedThreadId={node?.data.threadId} selected={selectedIds} revision={rootRevision} onChange={changeSelection} onLocate={locateRoot} onRenamed={refresh} />}<button className="collapse-picker" onClick={() => setPickerOpen(!pickerOpen)} aria-expanded={pickerOpen} aria-label={pickerOpen ? "收起会话栏" : "展开会话栏"} title={pickerOpen ? "收起会话栏" : "展开会话栏"}>{pickerOpen ? "‹" : "›"}</button></div>
      <section className="center-column"><div className="canvas-toolbar"><div><h1>对话地图 <small>{graph?.nodes.length || 0} 个节点</small></h1></div><div className="toolbar-tools"><select className="title-mode-select" aria-label="节点标题模式" value={titleMode} onChange={(event) => { const next = event.target.value as "question" | "precise"; setTitleMode(next); if (titleModeKey) savePreference(titleModeKey, next); }}><option value="question">问答模式</option><option value="precise">精确标题</option></select><button className="title-mode-help" type="button" aria-label="标题模式说明" data-tooltip="提问模式：新节点以问题为标题，回复按 Markdown 显示。精确模式：后续回复输出含 title 和 answer 的 JSON，title 用作节点标题；Codex Desktop 原始会话也会显示 JSON，可能影响阅读，请按需使用。切换只影响之后创建的节点，已有节点不会更改；右侧标题始终与节点一致。">?</button><span className="branch-legend"><i />真实分支</span><span className="line-legend" /><button onClick={() => void refresh()} title="刷新">↻</button></div></div>{graph?.uncertain.length ? <div className="notice">有 {graph.uncertain.length} 个会话的祖先关系无法确认，已作为独立根显示。</div> : null}{error && <div className="notice error">{error}</div>}
        <div className="canvas-area">{graph ? <WorkflowCanvas layoutRevision={layoutRevision} focusRequest={focusRequest} graph={graph} selected={selected} viewport={data?.canvas.viewport} onSelect={setSelected} onMove={move} onViewport={saveViewport} onFork={onFork} onCheck={id => void checkCreation(id)} onArrange={arrange} arranging={arranging} /> : <div className="loading canvas-loading">正在读取会话…</div>}{graph && !graph.nodes.length && !loading && <div className="canvas-empty"><div className="empty-symbol">✳</div><h2>先选几段对话</h2><p>从左侧加入会话，或开启一个新的根会话。</p><button className="primary-button" onClick={() => setComposer({})}>开启新方向 ↗</button></div>}{loading && <LoadingScreen phase={loading.phase} error={loading.error} onRetry={() => retryLoading.current()} />}</div>
      </section><aside className={`right-column ${conversationOpen ? "" : "collapsed"}`}>{conversationOpen && <SidebarGrip side="right" />}{conversationOpen && <div className="thread-model"><select aria-label="当前会话后续模型" value={threadModel} onChange={(e) => setModelsByThread((previous) => ({ ...previous, [threadId || ""]: e.target.value }))} disabled={savingModel || !threadId}><option value="">选择后续回复模型</option>{threadModels.map((entry) => <option key={entry.model} value={entry.model}>{entry.displayName || entry.model}</option>)}</select><button disabled={!threadId || !threadModel || savingModel} onClick={() => void applyModel()}>应用到当前会话</button>{modelFeedback && <small role="status">{modelFeedback}</small>}</div>}{conversationOpen && (node ? <Suspense fallback={<aside className="conversation-panel"><SkeletonContent loading kind="answer"><div /></SkeletonContent></aside>}><ConversationPanel pending={Boolean(loading && !loading.error)} node={node} onSave={async (id, patch) => { await api(`/api/canvas/nodes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }); await refresh(); }} onEditPrompt={(n, prompt) => setComposer({ target: n.data.turnIndex > 0 ? graph?.nodes.find((x) => x.data.threadId === n.data.threadId && x.data.turnIndex === n.data.turnIndex - 1) : undefined, initial: prompt, forceFork: true })} /></Suspense> : <aside className="conversation-panel"><header className="conversation-head"><div><small>当前轮次最终回答</small><h2>{selectedCreation ? "节点创建进度" : "回答预览"}</h2></div><span className="turn-pill">未选择</span></header><div className="conversation-actions"><button disabled>修改提问并另开分支</button><span>原始历史只读</span></div><details className="node-edit"><summary>编辑节点标题与回答摘要</summary></details><SkeletonContent loading={Boolean(loading && !loading.error)} kind="answer"><div className="conversation-empty">{selectedCreation ? <><p>{selectedCreation.prompt || "附件消息"}</p>{selectedCreation.files.length > 0 && <small>{selectedCreation.files.map(file => file.name).join("、")}</small>}<p role="status">{selectedCreation.error || (selectedCreation.stage === "syncing" ? "对话已创建，正在同步节点…" : "已在画布预览，正在后台创建…")}</p>{(selectedCreation.stage === "error" || selectedCreation.stage === "syncing") && <button onClick={() => void checkCreation(`pending:${selectedCreation.id}`)}>检查结果</button>}<small>草稿暂存在本页。刷新前请先确认创建结果。</small>{selectedCreation.stage === "error" && <button title="仅隐藏本页提示，不会删除或停止真实对话" onClick={() => { setCreations(tasks => tasks.filter(task => task.id !== selectedCreation.id)); setSelected(""); }}>隐藏提示</button>}</> : <><h3>选中一个对话节点</h3><p>回答会在这里按需加载。</p></>}</div></SkeletonContent></aside>)}<button className="collapse-conversation" onClick={() => setConversationOpen(!conversationOpen)} aria-expanded={conversationOpen} aria-label={conversationOpen ? "收起对话栏" : "展开对话栏"} title={conversationOpen ? "收起对话栏" : "展开对话栏"}>{conversationOpen ? "›" : "‹"}</button></aside>
    </div>{guideOpen && <GuidePanel onClose={closeGuide} />}{approvals.length > 0 && <Suspense fallback={<div role="status">正在加载审批…</div>}><ApprovalPanel approvals={approvals} onDecide={(id, decision, extra) => void decide(id, decision, extra)} /></Suspense>}{composer && <Suspense fallback={<div className="modal-scrim"><section className="composer-modal" role="status">正在打开输入框…</section></div>}><Composer key={`${data?.canvas.cwd || ""}:${composer.target?.id || "root"}:${composer.initial === undefined ? "draft" : "edit"}`} cwd={data?.canvas.cwd || ""} target={composer.target} initial={composer.initial} initialForceFork={composer.forceFork} onClose={() => setComposer(null)} onSubmit={submit} /></Suspense>}</main>;
}
export default function App() { return <ReactFlowProvider><Workbench /></ReactFlowProvider>; }
