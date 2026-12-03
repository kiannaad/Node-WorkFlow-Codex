import { lazy, Suspense, useEffect, useRef, useState } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import SkeletonContent from "./SkeletonContent.js";
import remarkGfm from "remark-gfm";
import { embedded, openDesktopLink } from "../desktop-bridge.js";
import { api } from "../api.js";
import type { GraphNode } from "../types.js";
import { readAnswer, type ItemEntry } from "../answer-cache.js";
const MermaidDiagram = lazy(() => import("./MermaidDiagram.js"));

function content(item: Record<string, unknown>) {
  if (item.type === "agentMessage" && typeof item.text === "string") { try { const structured = JSON.parse(item.text) as { answer?: unknown }; if (typeof structured.answer === "string") return structured.answer; } catch { /* plain message */ } return item.text; }
  return "";
}

export default function ConversationPanel({ pending = false, node, onEditPrompt, onSave }: { pending?: boolean; node?: GraphNode; onEditPrompt(node: GraphNode, prompt: string): void; onSave(id: string, patch: { title: string; summary: string }): Promise<void> }) {
  const [items, setItems] = useState<ItemEntry[]>([]); const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [title, setTitle] = useState(""); const [summary, setSummary] = useState(""); const [saving, setSaving] = useState(false);
  const requestId = useRef(0);
  const [loadedFor, setLoadedFor] = useState("");
  const contentKey = node ? `${node.data.threadId}:${node.id}` : "";
  const contentLoading = busy || pending || Boolean(node && loadedFor !== contentKey);
  useEffect(() => { setTitle(node?.data.title || ""); setSummary(node?.data.summary || ""); }, [node?.id, node?.data.title, node?.data.summary]);
  async function load(threadId: string, turnId: string) {
    const currentRequest = ++requestId.current;
    setBusy(true); setError("");
    try {
      const entries = await readAnswer(threadId, turnId, node?.data.status);
      if (requestId.current !== currentRequest) return;
      setItems(entries);
    } catch (e) { if (requestId.current === currentRequest) setError(e instanceof Error ? e.message : "读取会话失败"); }
    finally { if (requestId.current === currentRequest) { setLoadedFor(`${threadId}:${turnId}`); setBusy(false); } }
  }
  useEffect(() => { if (node) void load(node.data.threadId, node.id); else { requestId.current++; setItems([]); setBusy(false); } return () => { requestId.current++; }; }, [node?.data.threadId, node?.id, node?.data.status]);
  useEffect(() => {
    const reload = (event: Event) => {
      const id = (event as CustomEvent<{ threadId?: string }>).detail?.threadId;
      if (node && (!id || id === node.data.threadId)) void load(node.data.threadId, node.id);
    };
    window.addEventListener("workflow-threads-changed", reload);
    window.addEventListener("workflow-external-changed", reload);
    return () => {
      window.removeEventListener("workflow-threads-changed", reload);
      window.removeEventListener("workflow-external-changed", reload);
    };
  }, [node?.id, node?.data.threadId, node?.data.status]);

  const originalPrompt = node?.data.originalPrompt || node?.data.title || "";
  const assistantMessages = items.filter((entry) => entry.item.type === "agentMessage");
  const finalAnswer = [...assistantMessages].reverse().find((entry) => entry.item.phase === "final_answer") || (node?.data.status === "completed" ? assistantMessages.filter(({ item }) => item.phase == null).at(-1) : undefined);
  return <aside className="conversation-panel"><header className="conversation-head"><div><small>当前轮次最终回答</small><h2>{node?.data.threadTitle || "回答预览"}</h2></div><span className="turn-pill">{node ? `当前 T${node.data.turnIndex + 1}` : "未选择"}</span></header><div className="conversation-actions"><button disabled={!node || pending} onClick={() => { if (node) onEditPrompt(node, originalPrompt); }}>修改提问并另开分支</button><span>原始历史只读</span></div><details className="node-edit"><summary>编辑节点标题与回答摘要</summary><label>画布标题<input value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} /></label><label>回答摘要<textarea value={summary} maxLength={3000} onChange={(e) => setSummary(e.target.value)} /></label><button disabled={saving || !node || pending} onClick={() => { if (!node) return; setSaving(true); void onSave(node.id, { title, summary }).finally(() => setSaving(false)); }}>{saving ? "保存中…" : "保存画布编辑"}</button></details><div className="messages"><SkeletonContent loading={contentLoading} kind="answer">{error && <div className="inline-error">{error}</div>}{!error && finalAnswer && <article className="final-answer"><ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml urlTransform={(url, key) => key === "href" && /^(?:[A-Za-z]:[/\\\\]|\/?[A-Za-z]:\/|file:\/\/\/|\.{1,2}\/)/i.test(url) ? url : defaultUrlTransform(url)} components={{ pre: ({ children }) => <div className="markdown-code-block">{children}</div>, code: ({ className, children, ...props }) => /(?:^|\s)language-mermaid(?:\s|$)/i.test(className || "") ? <Suspense fallback={<div role="status">正在加载图表引擎…</div>}><MermaidDiagram source={String(children).replace(/\n$/, "")} /></Suspense> : <code className={className} {...props}>{children}</code>, a: ({ href, children }) => href && /^https?:\/\//i.test(href) ? <a href={href} target="_blank" rel="noopener noreferrer" onClick={(event) => { if (embedded) { event.preventDefault(); void openDesktopLink(href).catch((error: Error) => setError(error.message)); } }}>{children}</a> : href && !/^(?:#|[a-z]+:)/i.test(href.replace(/^(?:file:\/\/\/|\/?[a-z]:)/i, "")) ? <a href={href} onClick={(e) => { e.preventDefault(); void api("/api/open-file", { method: "POST", body: JSON.stringify({ path: href }) }).catch((error: Error) => setError(error.message)); }}>{children}</a> : <span>{children}</span> }}>{content(finalAnswer.item)}</ReactMarkdown></article>}{!contentLoading && !error && !finalAnswer && <div className="loading">{node ? "本轮还没有最终回答。" : "选中一个对话节点，在这里阅读回答。"}</div>}</SkeletonContent></div></aside>;
}
