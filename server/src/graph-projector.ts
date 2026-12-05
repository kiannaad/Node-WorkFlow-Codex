import type { CanvasState } from "./canvas-store.js";

export type Turn = { id: string; status: string; items?: Array<Record<string, unknown>>; startedAt?: number | null; completedAt?: number | null };
export type ThreadSnapshot = { id: string; name?: string | null; preview?: string; cwd?: string; forkedFromId?: string | null; sessionId?: string; turns: Turn[] };
export type GraphNode = { id: string; type: "turn"; position: { x: number; y: number }; data: { title: string; originalPrompt: string; summary: string; threadId: string; threadTitle: string; rootName?: string; status: string; structural: boolean; turnIndex: number } };
export type GraphSnapshot = { nodes: GraphNode[]; edges: Array<{ id: string; source: string; target: string; type: "smoothstep" }>; includedAncestorThreadIds: string[]; uncertain: string[] };

function textOf(item: Record<string, unknown> | undefined): string {
  if (!item) return "";
  if (item.type === "userMessage" && Array.isArray(item.content)) return item.content.map((c) => typeof c === "object" && c && "text" in c ? String((c as { text: unknown }).text) : "").join("\n").trim();
  if (item.type === "agentMessage") {
    if (typeof item.text !== "string") return "";
    try { const structured = JSON.parse(item.text) as { answer?: unknown }; if (typeof structured.answer === "string") return structured.answer.trim(); } catch { /* plain text response */ }
    return item.text.trim();
  }
  return "";
}
function summaryOf(turn: Turn) {
  const finalItem = (turn.items || []).filter((x) => x.type === "agentMessage").at(-1);
  let answer = textOf(finalItem);
  if (finalItem && typeof finalItem.text === "string") { try { const structured = JSON.parse(finalItem.text) as { summary?: unknown }; if (typeof structured.summary === "string") answer = structured.summary; } catch { /* local excerpt fallback */ } }
  return answer.split(/\n\s*\n/).find(Boolean)?.slice(0, 220) || "回答生成中…";
}

// Reserve a lane per leaf and center each parent over its children's span.
export function treePositions(graph: Pick<GraphSnapshot, "nodes" | "edges">) {
  const children = new Map<string, string[]>();
  const parent = new Map<string, string>();
  const known = new Set(graph.nodes.map(node => node.id));
  const edges = [...graph.edges].sort((a, b) => Number(b.id.startsWith("branch:")) - Number(a.id.startsWith("branch:")));
  for (const { source, target } of edges) {
    if (source === target || !known.has(source) || !known.has(target) || parent.has(target)) continue;
    parent.set(target, source);
    const siblings = children.get(source) ?? [];
    siblings.push(target);
    children.set(source, siblings);
  }

  const positions: CanvasState["nodePositions"] = {};
  const visited = new Set<string>();
  let nextLane = 0;
  const ids = graph.nodes.map(node => node.id);
  for (const root of [...ids.filter(id => !parent.has(id)), ...ids]) {
    if (visited.has(root)) continue;
    const stack = [{ id: root, depth: 0, leaving: false }];
    while (stack.length) {
      const { id, depth, leaving } = stack.pop()!;
      const descendants = children.get(id) ?? [];
      if (!leaving) {
        if (visited.has(id)) continue;
        visited.add(id);
        stack.push({ id, depth, leaving: true });
        for (const child of [...descendants].reverse()) {
          if (!visited.has(child)) stack.push({ id: child, depth: depth + 1, leaving: false });
        }
        continue;
      }
      const lanes = descendants.map(child => positions[child]?.y).filter((y): y is number => y !== undefined);
      positions[id] = { x: depth * 350, y: lanes.length ? (lanes[0] + lanes[lanes.length - 1]) / 2 : nextLane++ * 220 };
    }
    nextLane++;
  }
  return { positions, parent };
}

function placeUnpinned(graph: GraphSnapshot, saved: CanvasState["nodePositions"]) {
  const { positions, parent } = treePositions(graph);
  const hasSaved = graph.nodes.some(node => saved[node.id]);
  if (!hasSaved) return graph.nodes.map(node => ({ ...node, position: positions[node.id] }));

  const placed = new Map(graph.nodes.filter(node => saved[node.id]).map(node => [node.id, saved[node.id]]));
  const ordered = [...graph.nodes].sort((a, b) => positions[a.id].x - positions[b.id].x);
  for (const node of ordered) {
    if (placed.has(node.id)) continue;
    const target = positions[node.id];
    const parentId = parent.get(node.id);
    const origin = parentId ? placed.get(parentId) : undefined;
    const parentTarget = parentId ? positions[parentId] : undefined;
    const x = origin ? origin.x + 350 : target.x;
    const centerY = origin && parentTarget ? origin.y + target.y - parentTarget.y : target.y;
    let y = centerY;
    let lane = 0;
    while ([...placed.values()].some(other => Math.abs(other.x - x) < 285 && Math.abs(other.y - y) < 200)) {
      lane++;
      y = centerY + Math.ceil(lane / 2) * 220 * (lane % 2 ? 1 : -1);
    }
    placed.set(node.id, { x, y });
  }
  return graph.nodes.map(node => ({ ...node, position: placed.get(node.id)! }));
}

export function project(canvas: CanvasState, threads: ThreadSnapshot[]): GraphSnapshot {
  const byId = new Map(threads.map((t) => [t.id, t]));
  const included = new Set(canvas.threadIds);
  const required = new Set<string>();
  const uncertain: string[] = [];
  for (const id of canvas.threadIds) {
    let current = byId.get(id);
    const seen = new Set<string>();
    while (current?.forkedFromId && !seen.has(current.id)) {
      seen.add(current.id);
      const parent = byId.get(current.forkedFromId);
      if (!parent) { uncertain.push(current.id); break; }
      required.add(parent.id);
      current = parent;
    }
  }
  const depths = new Map<string, number>();
  const depth = (thread: ThreadSnapshot) => {
    const cached = depths.get(thread.id);
    if (cached !== undefined) return cached;
    let n = 0; let current: ThreadSnapshot | undefined = thread; const seen = new Set<string>();
    while (current?.forkedFromId && byId.has(current.forkedFromId) && !seen.has(current.id)) { seen.add(current.id); current = byId.get(current.forkedFromId); n++; }
    depths.set(thread.id, n); return n;
  };
  const visibleThreads = threads.filter((t) => included.has(t.id) || required.has(t.id)).sort((a, b) => depth(a) - depth(b));
  const nodes: GraphNode[] = [];
  const edges: GraphSnapshot["edges"] = [];
  const seenTurns = new Set<string>();
  const threadTurnIds = new Map<string, string[]>();
  for (const thread of visibleThreads) {
    const ids: string[] = [];
    let displayTurns = thread.turns;
    if (required.has(thread.id) && !included.has(thread.id)) {
      const childThreads = visibleThreads.filter((candidate) => candidate.forkedFromId === thread.id);
      const anchorIndices = childThreads.flatMap((child) => {
        const childIds = new Set(child.turns.map((turn) => turn.id));
        return thread.turns.map((turn, index) => childIds.has(turn.id) ? index : -1).filter((index) => index >= 0);
      });
      const lastRequired = Math.max(-1, ...anchorIndices);
      if (lastRequired >= 0) displayTurns = thread.turns.slice(0, lastRequired + 1);
    }
    displayTurns.forEach((turn, index) => {
      ids.push(turn.id);
      if (seenTurns.has(turn.id)) return;
      seenTurns.add(turn.id);
      const user = (turn.items || []).find((x) => x.type === "userMessage");
      const userText = textOf(user);
      const preciseTitle = userText.includes("\n\n[Node Workflow 精确标题]");
      const rawTitle = userText.split("\n\n[Node Workflow 精确标题]")[0].split("\n\n本机附件路径：")[0];
      const override = canvas.nodeOverrides[turn.id];
      const finalMessage = (turn.items || []).filter(item => item.type === "agentMessage" && typeof item.text === "string").at(-1);
      let generatedTitle: string | undefined;
      try { const output = JSON.parse(String(finalMessage?.text || "")) as { title?: unknown }; if (typeof output.title === "string") generatedTitle = output.title.trim().slice(0, 90) || undefined; } catch { /* A plain Markdown answer has no generated title. */ }
      nodes.push({ id: turn.id, type: "turn", position: { x: 0, y: 0 }, data: {
        title: override?.title ?? (preciseTitle && generatedTitle ? generatedTitle : rawTitle.slice(0, 90) || "新对话"), originalPrompt: rawTitle,
        summary: override?.summary ?? summaryOf(turn),
        rootName: index === 0 && !thread.forkedFromId ? thread.name || undefined : undefined,
        threadId: thread.id, threadTitle: thread.name || thread.preview || thread.id.slice(0, 8), status: turn.status,
        structural: required.has(thread.id) && !included.has(thread.id), turnIndex: index,
      } });
    });
    threadTurnIds.set(thread.id, ids);
    for (let i = 1; i < ids.length; i++) if (ids[i - 1] !== ids[i]) edges.push({ id: `turn:${ids[i - 1]}:${ids[i]}`, source: ids[i - 1], target: ids[i], type: "smoothstep" });
  }
  for (const child of visibleThreads) {
    if (!child.forkedFromId) continue;
    const parentIds = threadTurnIds.get(child.forkedFromId);
    const childIds = threadTurnIds.get(child.id);
    if (!parentIds || !childIds) continue;
    const parentSet = new Set(parentIds);
    const shared = childIds.filter((id) => parentSet.has(id));
    const unique = childIds.find((id) => !parentSet.has(id));
    const anchor = shared.at(-1);
    if (anchor && unique) edges.push({ id: `branch:${anchor}:${unique}`, source: anchor, target: unique, type: "smoothstep" });
    else if (!anchor) uncertain.push(child.id);
  }
  const graph: GraphSnapshot = {
    nodes, edges: [...new Map(edges.map(edge => [edge.source + ":" + edge.target, edge])).values()],
    includedAncestorThreadIds: [...required], uncertain,
  };
  return { ...graph, nodes: placeUnpinned(graph, canvas.nodePositions) };
}
