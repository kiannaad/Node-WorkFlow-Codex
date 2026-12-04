import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import { findComposerEntry, type ComposerEntry } from "../../../server/src/composer-catalog.js";
import "../command-input.css";

export default function CommandInput({ value, onChange, busy, onSend }: { value: string; onChange(value: string): void; busy: boolean; onSend(): void }) {
  const [activated, setActivated] = useState(false);
  useEffect(() => { if (/(?:^|\s)[/@]/u.test(value)) setActivated(true); }, [value]);
  const [entries, setEntries] = useState<ComposerEntry[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const [caret, setCaret] = useState(value.length), [dismissed, setDismissed] = useState(false), [active, setActive] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null), mirror = useRef<HTMLPreElement>(null), popup = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!activated) return;
    const controller = new AbortController();
    void api<{data: ComposerEntry[]}>("/api/composer-options", { signal: controller.signal }).then(result => setEntries(result.data)).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [activated]);
  const query = useMemo(() => /(?:^|\s)([/@])([\p{L}\p{N}_:.-]*)$/u.exec(value.slice(0, caret)), [value, caret]);
  const options = useMemo(() => query ? entries.filter(entry => (query[1] === "/" ? entry.kind === "skill" : findComposerEntry(entry.name, "@", entries)?.id === entry.id) && `${entry.name} ${entry.label} ${entry.description}`.toLowerCase().includes(query[2].toLowerCase())) : [], [entries, query]);
  const open = Boolean(query && !dismissed && !busy);
  useEffect(() => { setActive(0); }, [query?.[0]]);
  useEffect(() => {
    const list = popup.current, option = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !option) return;
    if (option.offsetTop < list.scrollTop + 32) list.scrollTop = Math.max(0, option.offsetTop - 32);
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
  }, [active]);
  useEffect(() => { const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setDismissed(true); }; document.addEventListener("pointerdown", outside); return () => document.removeEventListener("pointerdown", outside); }, []);
  function choose(entry: ComposerEntry) {
    if (!query) return;
    const start = caret - query[2].length - 1, token = `${query[1]}${entry.name} `;
    onChange(value.slice(0, start) + token + value.slice(caret)); setDismissed(true);
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(start + token.length, start + token.length); setCaret(start + token.length); });
  }
  const parts: React.ReactNode[] = []; let last = 0, recognized = 0;
  for (const match of value.matchAll(/(?:^|\s)([/@])([\p{L}\p{N}_:.-]+)/gu)) {
    const entry = findComposerEntry(match[2], match[1], entries);
    if (!entry) continue;
    const start = match.index! + match[0].length - match[2].length - 1;
    parts.push(value.slice(last, start), <mark className={`command-token ${entry.kind}`} key={start}>{value.slice(start, start + match[2].length + 1)}</mark>); last = start + match[2].length + 1; recognized++;
  }
  parts.push(value.slice(last), " ");
  return <div className="command-input" ref={root}>
    <div className="command-editor"><pre aria-hidden="true" ref={mirror}>{parts}</pre><textarea aria-label="提问标题与发送内容" autoFocus ref={input} value={value} disabled={busy} maxLength={20000} placeholder="写下问题，输入 / 选择技能，@ 引用技能或插件…" role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? "composer-options" : undefined} aria-activedescendant={open && options[active] ? `composer-option-${active}` : undefined}
      onChange={event => { onChange(event.target.value); setCaret(event.target.selectionStart); setDismissed(false); }} onSelect={event => setCaret(event.currentTarget.selectionStart)}
      onScroll={event => { if (mirror.current) { mirror.current.scrollTop = event.currentTarget.scrollTop; mirror.current.scrollLeft = event.currentTarget.scrollLeft; } }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (open && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setDismissed(true); return; }
        if (open && options.length && ["ArrowDown", "ArrowUp", "Enter", "Tab"].includes(event.key) && !event.ctrlKey && !event.metaKey) {
          event.preventDefault(); if (event.key === "ArrowDown") setActive(index => (index + 1) % options.length); else if (event.key === "ArrowUp") setActive(index => (index - 1 + options.length) % options.length); else choose(options[Math.min(active, options.length - 1)]); return;
        }
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); onSend(); }
      }} /></div>
    {open && <div className="command-popup" ref={popup} id="composer-options" role="listbox" aria-label="技能与插件候选">
      <div className="command-popup-heading">{query?.[1] === "/" ? "技能" : "技能与插件"}<span>↑↓ 选择 · Enter / Tab 插入</span></div>
      {loading ? <p>正在读取可用技能与插件…</p> : error ? <p role="alert">读取失败：{error}</p> : !options.length ? <p>没有匹配项。Desktop 专属界面命令请在 Desktop 输入框使用。</p> : options.map((entry, index) => <button type="button" role="option" id={`composer-option-${index}`} aria-selected={index === active} key={entry.id} onPointerMove={() => setActive(index)} onMouseDown={event => event.preventDefault()} onClick={() => choose(entry)}><span className="command-option-icon">{entry.kind === "skill" ? "/" : "@"}</span><span><strong>{entry.label}<small>{entry.name}</small></strong><em>{entry.description}</em></span><small>{entry.kind === "skill" ? "技能" : "插件"}</small></button>)}
    </div>}
    <div className="command-hint" aria-live="polite">{recognized ? `${recognized} 个引用已识别，将随消息发送` : error ? "技能与插件列表读取失败；引用状态未验证" : "输入 / 或 @ 选择引用；高亮表示已识别，不代表已执行"}</div>
  </div>;
}
