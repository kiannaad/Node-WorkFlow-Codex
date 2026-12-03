import { useState } from "react";
import type { ApprovalEvent } from "../types.js";

function Card({ approval, onDecide }: { approval: ApprovalEvent; onDecide(id: string, decision: string, extra?: Record<string, unknown>): void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const p = approval.params || {}; const questions = Array.isArray(p.questions) ? p.questions as Array<Record<string, unknown>> : [];
  const isQuestion = approval.method === "item/tool/requestUserInput";
  const isElicitation = approval.method === "mcpServer/elicitation/request";
  const available = Array.isArray(p.availableDecisions) ? p.availableDecisions : null;
  const canAccept = !available || available.some((d) => d === "accept" || (typeof d === "object" && d !== null && "acceptWithExecpolicyAmendment" in d));
  const answersComplete = questions.every((q) => (answers[String(q.id)] || "").trim().length > 0);
  const detail = String(p.command || p.reason || p.cwd || p.message || (isQuestion ? "请补充以下信息" : "Codex 正在等待你的决定"));
  const submitAnswers = () => onDecide(approval.id, "accept", { answers: Object.fromEntries(questions.map((q) => [String(q.id), { answers: [answers[String(q.id)] || ""] }])) });
  return <section className="approval-card" key={approval.id}><span className="approval-mark">!</span><div><small>需要你的确认 · {approval.method.includes("fileChange") ? "文件更改" : approval.method.includes("permissions") ? "权限请求" : isQuestion ? "需要补充信息" : isElicitation ? "外部工具表单" : "命令 / 网络"}</small><pre>{detail}</pre>
    {isQuestion && questions.map((q) => <label className="approval-question" key={String(q.id)}>{String(q.question || q.header || "你的回答")}<input type={q.isSecret ? "password" : "text"} value={answers[String(q.id)] || ""} onChange={(e) => setAnswers((v) => ({ ...v, [String(q.id)]: e.target.value }))} />{Array.isArray(q.options) && <select value={answers[String(q.id)] || ""} onChange={(e) => setAnswers((v) => ({ ...v, [String(q.id)]: e.target.value }))}><option value="">选择一个答案…</option>{(q.options as Array<Record<string, unknown>>).map((o) => <option key={String(o.label)} value={String(o.label)}>{String(o.label)}</option>)}</select>}</label>)}
    {isElicitation && <p className="approval-note">此表单需要在 Codex 原会话中处理，工作台不会代填外部表单。</p>}
    <footer>{isElicitation ? <button onClick={() => onDecide(approval.id, "decline")}>拒绝请求</button> : <button onClick={() => onDecide(approval.id, "decline")}>拒绝</button>}{!isElicitation && canAccept && <button className="primary-button" disabled={isQuestion && !answersComplete} onClick={() => isQuestion ? submitAnswers() : onDecide(approval.id, "accept")}>{isQuestion ? "提交回答" : "允许一次"}</button>}</footer>
  </div></section>;
}
export default function ApprovalPanel({ approvals, onDecide }: { approvals: ApprovalEvent[]; onDecide(id: string, decision: string, extra?: Record<string, unknown>): void }) {
  if (!approvals.length) return null;
  return <div className="approval-stack">{approvals.map((approval) => <Card key={approval.id} approval={approval} onDecide={onDecide} />)}</div>;
}
