import type { GraphSnapshot } from "../types.js";

export function rootFocusNode(graph: GraphSnapshot, rootThreadId: string, end: "head" | "tail") {
  const root = graph.nodes.find(node => node.data.threadId === rootThreadId && node.data.turnIndex === 0);
  if (!root || end === "head") return root;
  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  const children = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target) || edge.source === edge.target) continue;
    children.set(edge.source, [...(children.get(edge.source) || []), edge.target]);
  }
  const depth = new Map([[root.id, 0]]);
  const queue = [root.id];
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index], nextDepth = depth.get(id)! + 1;
    for (const child of children.get(id) || []) {
      // Bound malformed cyclic graphs while still finding the longest valid path.
      if (nextDepth >= graph.nodes.length || nextDepth <= (depth.get(child) ?? -1)) continue;
      depth.set(child, nextDepth);
      queue.push(child);
    }
  }
  return [...depth].filter(([id]) => !(children.get(id) || []).some(child => depth.has(child)))
    .map(([id, length]) => ({ node: byId.get(id)!, length }))
    .sort((a, b) => b.length - a.length || b.node.position.y - a.node.position.y || b.node.position.x - a.node.position.x || a.node.id.localeCompare(b.node.id))[0]?.node || root;
}
