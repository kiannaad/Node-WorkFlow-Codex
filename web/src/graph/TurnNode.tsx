import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";

export type TurnData = { title: string; originalPrompt: string; summary: string; threadId: string; threadTitle: string; rootName?: string; status: string; structural: boolean; turnIndex: number; onFork?: (id: string) => void };
function TurnNode({ id, data, selected }: NodeProps & { data: TurnData }) {
  return <article className={`turn-card ${selected ? "selected" : ""} ${data.structural ? "structural" : ""}`}>
    <Handle type="target" position={Position.Left} />
    <header><span className="turn-index">T{String(data.turnIndex + 1).padStart(2, "0")}</span><span className={`status ${data.status}`}>{data.status === "completed" ? "完成" : data.status === "inProgress" ? "生成中" : data.status}</span></header>
    {data.rootName && <div className="root-name" title={data.rootName}>{data.rootName}</div>}
    <h3>{data.title || "新对话"}</h3><p>{data.summary || "尚无回答摘要"}</p>
    <button className="fork-button nodrag" aria-label="从此轮继续或创建分支" title="从此轮继续或创建分支" onClick={(e) => { e.stopPropagation(); data.onFork?.(id); }}>+</button>
    <Handle type="source" position={Position.Right} />
  </article>;
}
export default memo(TurnNode);
