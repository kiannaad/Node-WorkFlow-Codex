import { useCallback, useEffect, useMemo, useRef } from "react";
import { Background, BackgroundVariant, Controls, MiniMap, ReactFlow, useNodesState, useReactFlow, type Node, type Edge } from "@xyflow/react";
import TurnNode, { type TurnData } from "./TurnNode.js";
import type { GraphSnapshot } from "../types.js";

const nodeTypes = { turn: TurnNode };
const edgeStyle = { stroke: "#777777", strokeWidth: 1.5 };
const panButtons = [0, 1];
const proOptions = { hideAttribution: true };
const minimapColor = (node: Node) => node.selected ? "#cccccc" : "#626262";

function sameData(a: TurnData, b: TurnData) {
  return Object.keys(a).length === Object.keys(b).length && (Object.keys(b) as Array<keyof TurnData>).every(key => a[key] === b[key]);
}
export default function WorkflowCanvas({ graph, layoutRevision, focusRequest, selected, viewport, onSelect, onMove, onViewport, onFork, onCheck, onArrange, arranging }: { graph: GraphSnapshot; layoutRevision: number; focusRequest?: { id: string; immediate?: boolean }; selected?: string; viewport?: { x: number; y: number; zoom: number }; onSelect(id: string): void; onMove(id: string, x: number, y: number): void; onViewport(x: number, y: number, zoom: number): void; onFork(id: string): void; onCheck(id: string): void; onArrange(): Promise<void>; arranging: boolean }) {
  const rf = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<TurnData>>([]);
  const appliedLayoutRevision = useRef(0);
  const previousGraph = useRef<GraphSnapshot["nodes"]>([]);
  const checkRef = useRef(onCheck);
  checkRef.current = onCheck;
  const check = useCallback((id: string) => checkRef.current(id), []);
  const forkRef = useRef(onFork);
  useEffect(() => { forkRef.current = onFork; }, [onFork]);
  const fork = useCallback((id: string) => forkRef.current(id), []);

  useEffect(() => {
    const forceLayout = appliedLayoutRevision.current !== layoutRevision;
    appliedLayoutRevision.current = layoutRevision;
    const previous = previousGraph.current;
    previousGraph.current = graph.nodes;
    const serverPositions = new Map(previous.map(node => [node.id, node.position]));
    setNodes((current) => {
      const byId = new Map(current.map(node => [node.id, node]));
      const next = graph.nodes.map((node): Node<TurnData> => {
        const old = byId.get(node.id);
        const serverPosition = serverPositions.get(node.id);
        const data = { ...node.data, onFork: fork, onCheck: check };
        const isSelected = node.id === selected;
        if (!old) return { id: node.id, type: "turn", position: node.position, data, selected: isSelected };
        const unchangedPosition = serverPosition?.x === node.position.x && serverPosition?.y === node.position.y;
        const samePosition = old.position.x === node.position.x && old.position.y === node.position.y;
        const preservePosition = samePosition || (!forceLayout && (unchangedPosition || old.dragging));
        const position = preservePosition ? old.position : node.position;
        const stableData = sameData(old.data, data) ? old.data : data;
        if (old.selected === isSelected && old.position === position && old.data === stableData) return old;
        return { ...old, position, data: stableData, selected: isSelected };
      });
      return current.length === next.length && next.every((node, i) => node === current[i]) ? current : next;
    });
  }, [graph.nodes, layoutRevision, selected, fork, check, setNodes]);
  const edges = useMemo<Edge[]>(() => graph.edges.map((edge) => ({ ...edge, style: edgeStyle })), [graph.edges]);
  const handledFocus = useRef<typeof focusRequest>(undefined);
  useEffect(() => {
    if (!focusRequest || handledFocus.current === focusRequest) return;
    const node = nodes.find((item) => item.id === focusRequest.id);
    if (!node) return;
    const frame = requestAnimationFrame(() => {
      if (!rf.viewportInitialized) return;
      handledFocus.current = focusRequest;
      void rf.setCenter(node.position.x + (node.measured?.width ?? 250) / 2,
        node.position.y + (node.measured?.height ?? 153) / 2, { zoom: rf.getZoom(), duration: focusRequest.immediate ? 0 : 260 });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusRequest, nodes, rf]);
  const fit = useCallback(() => rf.fitView({ padding: 0.2, duration: 260 }), [rf]);
  const locate = useCallback(() => { const node = nodes.find((n) => n.id === selected); if (node) void rf.setCenter(node.position.x + 125, node.position.y + 76, { zoom: 1, duration: 260 }); }, [nodes, selected, rf]);
  return <div className="canvas-wrap"><ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} nodesDraggable={!arranging} nodeTypes={nodeTypes} nodesConnectable={false} edgesReconnectable={false} deleteKeyCode={null} elevateNodesOnSelect onlyRenderVisibleElements defaultViewport={viewport || { x: 0, y: 0, zoom: 1 }} fitView={!viewport} onNodeClick={(_, n) => onSelect(n.id)} onNodeDragStop={(_, n) => onMove(n.id, n.position.x, n.position.y)} onMoveEnd={(_, v) => onViewport(v.x, v.y, v.zoom)} panOnDrag={panButtons} panActivationKeyCode="Space" zoomOnScroll zoomOnPinch zoomOnDoubleClick={false} minZoom={0.14} maxZoom={1.8} selectionOnDrag={false} proOptions={proOptions}>
    <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="#666666" /><Controls showInteractive={false} /><MiniMap pannable zoomable nodeColor={minimapColor} maskColor="rgba(32,32,32,.65)" />
  </ReactFlow><div className="canvas-quick-actions"><button onClick={locate} disabled={!selected} title="定位选中节点">定位选中</button><button disabled={arranging || !nodes.length} onClick={() => void onArrange()}>自动排布</button><button onClick={fit} title="适配全部节点">适配画布</button></div><div className="canvas-help">滚轮缩放 · 空格+拖动或中键移动 · 拖节点调整布局</div></div>;
}
