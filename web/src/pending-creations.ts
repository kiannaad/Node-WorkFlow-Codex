import type { GraphNode, GraphSnapshot } from "./types.js";
export function creationRequestId() {
  // getRandomValues is available in opaque MCP frames where randomUUID may not be.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export type CreationResult = { threadId: string; turnId: string; action?: string };
export type PendingCreation = { id: string; cwd: string; prompt: string; target?: GraphNode; files: File[]; model?: string; titleMode?: "question" | "precise"; forceFork: boolean; position: { x: number; y: number }; stage: "queued" | "creating" | "syncing" | "error"; error?: string; result?: CreationResult };
export function pendingPosition(graph: GraphSnapshot, target?: GraphNode) {
  const position = { x: target ? target.position.x + 450 : 0, y: target ? target.position.y : graph.nodes.length ? Math.max(...graph.nodes.map(n => n.position.y)) + 250 : 0 };
  while (graph.nodes.some(n => Math.abs(n.position.x - position.x) < 390 && Math.abs(n.position.y - position.y) < 230)) position.y += 250;
  return position;
}
export function withPendingCreations(base: GraphSnapshot | undefined, tasks: PendingCreation[], cwd?: string): GraphSnapshot | undefined {
  const visible = tasks.filter(task => task.cwd === cwd);
  if (!visible.length) return base;
  const graph = base || { nodes: [], edges: [], includedAncestorThreadIds: [], uncertain: [] };
  const nodes = visible.map((task): GraphNode => ({ id: `pending:${task.id}`, type: "turn", position: task.position, data: {
    title: task.prompt.slice(0, 90) || "附件消息", originalPrompt: task.prompt, summary: task.error || (task.stage === "queued" ? "已提交，准备创建…" : task.stage === "syncing" ? "对话已创建，正在同步画布…" : "正在后台创建对话…"), threadId: "", threadTitle: "待确认节点", status: task.stage === "error" ? "creationError" : "creating", structural: false, turnIndex: task.target ? task.target.data.turnIndex + 1 : 0, pending: true,
  } }));
  return { ...graph, nodes: [...graph.nodes, ...nodes], edges: [...graph.edges, ...visible.filter(task => task.target && graph.nodes.some(n => n.id === task.target!.id)).map(task => ({ id: `pending-edge:${task.id}`, source: task.target!.id, target: `pending:${task.id}`, type: "smoothstep" }))] };
}

export function paintPendingNode(id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let frame = 0;
    const timeout = window.setTimeout(() => { cancelAnimationFrame(frame); reject(new Error("节点预览尚未就绪，本次尚未发送，请回到原工作区后检查")); }, 8000);
    const inspect = () => {
      const element = document.querySelector<HTMLElement>(`.react-flow__node[data-id="pending:${id}"]`);
      const canvas = document.querySelector(".canvas-area");
      const bounds = element?.getBoundingClientRect(), area = canvas?.getBoundingClientRect();
      if (element && bounds && area && bounds.width > 0 && bounds.height > 0 && bounds.right > area.left && bounds.left < area.right && bounds.bottom > area.top && bounds.top < area.bottom && getComputedStyle(element).opacity !== "0") {
        frame = requestAnimationFrame(() => { clearTimeout(timeout); resolve(); });
      } else frame = requestAnimationFrame(inspect);
    };
    frame = requestAnimationFrame(inspect);
  });
}
