import CommandInput from "./CommandInput.js";
import { useEffect, useState } from "react";
import type { GraphNode } from "../types.js";
import { clearPreference, readPreference, savePreference } from "../preferences.js";

export default function Composer({ cwd, target, initial, initialForceFork = false, onClose, onSubmit }: { cwd: string; target?: GraphNode; initial?: string; initialForceFork?: boolean; onClose(): void; onSubmit(prompt: string, target?: GraphNode, files?: File[], forceFork?: boolean): Promise<void> }) {
  const draftKey = `node-workflow:draft:${cwd.toLowerCase()}:${target?.id || "root"}:${initial === undefined ? "compose" : "edit"}`;
  const [savedDraft] = useState(() => { try { return JSON.parse(readPreference(draftKey)) as { prompt?: string; forceFork?: boolean }; } catch { return {}; } });
  const [prompt, setPrompt] = useState(savedDraft.prompt ?? initial ?? ""); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [forceFork, setForceFork] = useState(savedDraft.forceFork ?? initialForceFork);
  const [files, setFiles] = useState<File[]>([]);
  useEffect(() => { if (prompt || forceFork) savePreference(draftKey, JSON.stringify({ prompt, forceFork })); else clearPreference(draftKey); }, [draftKey, prompt, forceFork]);
  function addFiles(incoming: FileList | File[]) {
    const next = [...files, ...Array.from(incoming)];
    if (next.length > 8 || next.reduce((size, file) => size + file.size, 0) > 32 * 1024 * 1024) {
      setError("最多添加 8 个附件，总大小不超过 32 MiB");
      return;
    }
    setFiles(next);
    setError("");
  }
  function pasteFiles(event: React.ClipboardEvent) {
    if (busy || !event.clipboardData.files.length) return;
    event.preventDefault();
    const pasted = Array.from(event.clipboardData.files).map((file, index) => file.name && file.name !== "image.png" ? file : new File([file], `粘贴图片-${Date.now()}-${index + 1}.${file.type === "image/jpeg" ? "jpg" : file.type === "image/webp" ? "webp" : "png"}`, { type: file.type }));
    addFiles(pasted);
  }
  async function send() { if (busy || (!prompt.trim() && !files.length)) return; setBusy(true); setError(""); try { await onSubmit(prompt.trim(), target, files, forceFork); clearPreference(draftKey); onClose(); } catch (e) { setError(e instanceof Error ? e.message : "提交失败"); } finally { setBusy(false); } }
  return <div className="modal-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}><section className="composer-modal" onPaste={pasteFiles} onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (!busy) addFiles(e.dataTransfer.files); }}><header><div><small>{target ? "继续对话 / 创建分支" : "新建根会话"}</small><h2>{target ? `从「${target.data.title}」继续` : "开启一个新方向"}</h2></div><button className="icon-button" onClick={onClose} disabled={busy}>×</button></header><label className="composer-label">提问标题与发送内容</label><CommandInput value={prompt} onChange={setPrompt} busy={busy} onSend={() => void send()} /><div className="composer-attachments"><label className="attachment-drop"><span aria-hidden="true">＋</span><strong>拖入或选择附件</strong><small>拖入、选择或 Ctrl+V 粘贴图片/视频 · 最多 8 个，总计 32 MiB</small><input aria-label="添加附件" type="file" multiple disabled={busy} onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} /></label>{files.length > 0 && <p>图片随消息发送。文档和视频以本地文件路径提供给 Codex。</p>}{files.length > 0 && <ul>{files.map((file, i) => <li key={i}>{file.name} <button type="button" disabled={busy} onClick={() => setFiles((items) => items.filter((_, index) => index !== i))}>移除</button></li>)}</ul>}</div>{target && <label className="composer-branch-mode"><input type="checkbox" checked={forceFork} disabled={busy} onChange={event => setForceFork(event.target.checked)} />强制新建独立分支<small>默认：末尾续写原会话；历史节点另开分支。已有记录保留。</small></label>}<div className="composer-foot"><span>{error || "Ctrl / ⌘ + Enter 发送 · 未发送文字自动保存"}</span><button className="primary-button" disabled={(!prompt.trim() && !files.length) || busy} onClick={() => void send()}>{busy ? "提交中…" : target ? "发送" : "创建会话"}<span>↗</span></button></div></section></div>;
}
