import { useState } from "react";
import type { GraphNode } from "../types.js";

export default function Composer({ target, initial, onClose, onSubmit }: { target?: GraphNode; initial?: string; onClose(): void; onSubmit(prompt: string, target?: GraphNode, files?: File[]): Promise<void> }) {
  const [prompt, setPrompt] = useState(initial || ""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  function addFiles(incoming: FileList) {
    const next = [...files, ...Array.from(incoming)];
    if (next.length > 8 || next.reduce((size, file) => size + file.size, 0) > 32 * 1024 * 1024) {
      setError("最多添加 8 个附件，总大小不超过 32 MiB");
      return;
    }
    setFiles(next);
    setError("");
  }
  async function send() { if (busy || (!prompt.trim() && !files.length)) return; setBusy(true); setError(""); try { await onSubmit(prompt.trim(), target, files); onClose(); } catch (e) { setError(e instanceof Error ? e.message : "提交失败"); } finally { setBusy(false); } }
  return <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}><section className="composer-modal" onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (!busy) addFiles(e.dataTransfer.files); }}><header><div><small>{target ? "新建分支" : "新建根会话"}</small><h2>{target ? `从「${target.data.title}」继续` : "开启一个新方向"}</h2></div><button className="icon-button" onClick={onClose} disabled={busy}>×</button></header><label className="composer-label">提问标题与发送内容</label><textarea autoFocus value={prompt} maxLength={20_000} onChange={(e) => setPrompt(e.target.value)} placeholder="写下问题，Codex 会在新会话中回答…" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") void send(); }} /><div className="composer-attachments"><label className="attachment-drop"><span aria-hidden="true">＋</span><strong>拖入或选择附件</strong><small>文件、图片或视频 · 最多 8 个，总计 32 MiB</small><input aria-label="添加附件" type="file" multiple disabled={busy} onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} /></label>{files.length > 0 && <p>图片随消息发送。文档和视频以本地文件路径提供给 Codex。</p>}{files.length > 0 && <ul>{files.map((file, i) => <li key={i}>{file.name} <button type="button" disabled={busy} onClick={() => setFiles((items) => items.filter((_, index) => index !== i))}>移除</button></li>)}</ul>}</div><div className="composer-foot"><span>{error || "Ctrl / ⌘ + Enter 发送"}</span><button className="primary-button" disabled={(!prompt.trim() && !files.length) || busy} onClick={() => void send()}>{busy ? "创建中…" : "创建会话"}<span>↗</span></button></div></section></div>;
}
