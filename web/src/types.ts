export type GraphNode = { id: string; type: "turn"; position: { x: number; y: number }; data: { title: string; generatedTitle?: string; originalPrompt: string; summary: string; threadId: string; threadTitle: string; rootName?: string; status: string; pending?: boolean; structural: boolean; turnIndex: number } };
export type GraphSnapshot = { nodes: GraphNode[]; edges: Array<{ id: string; source: string; target: string; type: string }>; includedAncestorThreadIds: string[]; uncertain: string[] };
export type CanvasResponse = { canvas: { cwd: string; threadIds: string[]; viewport?: { x: number; y: number; zoom: number } }; graph: GraphSnapshot };
export type ThreadRow = { id: string; name?: string | null; preview?: string; cwd?: string; status?: string; updatedAt?: number; forkedFromId?: string | null };
export type ApprovalEvent = { id: string; method: string; params: Record<string, unknown> };
