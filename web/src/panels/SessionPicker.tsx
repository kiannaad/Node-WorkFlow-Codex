import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import SkeletonContent from "./SkeletonContent.js";
import { api } from "../api.js";
import type { ThreadRow } from "../types.js";

type Root = { thread: ThreadRow; members: string[]; branches: ThreadRow[]; unresolved: boolean };

function groupThreads(rows: ThreadRow[]) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const roots = new Map<string, Root>();
  for (const row of byId.values()) {
    let root = row;
    const seen = new Set([row.id]);
    let unresolved = false;
    while (root.forkedFromId) {
      const parent = byId.get(root.forkedFromId);
      if (!parent || seen.has(parent.id)) { unresolved = true; break; }
      root = parent;
      seen.add(parent.id);
    }
    const group = roots.get(root.id) ?? { thread: root, members: [], branches: [], unresolved };
    group.members.push(row.id);
    if (row.id !== root.id) group.branches.push(row);
    roots.set(root.id, group);
  }
  return [...roots.values()];
}

export default function SessionPicker({ workspacePending = false, selected, selectedThreadId, revision, onChange, onLocate, onRenamed }: {
  workspacePending?: boolean; selected: string[]; selectedThreadId?: string; revision: number; onChange(ids: string[], focusRoot?: string): Promise<void>; onLocate(rootId: string, members: string[], end: "head" | "tail"): Promise<void>; onRenamed(): Promise<void>;
}) {
  const selectionRef = useRef({ selected, onChange, busy: false });
  selectionRef.current.selected = selected;
  selectionRef.current.onChange = onChange;
  const [openingDesktop, setOpeningDesktop] = useState(false);
  const [roots, setRoots] = useState<Root[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<Root>();
  const [draftName, setDraftName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [menu, setMenu] = useState<{ id: string; root?: Root; x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const element = menuRef.current;
    const rect = element.getBoundingClientRect();
    element.style.left = Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8)) + "px";
    element.style.top = Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8)) + "px";
    element.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    const dismiss = () => setMenu(null);
    const outside = (event: PointerEvent) => { if (!menuRef.current?.contains(event.target as Node)) dismiss(); };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Tab") dismiss();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") || []);
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", dismiss, true);
    document.addEventListener("wheel", dismiss, true);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", dismiss, true);
      document.removeEventListener("wheel", dismiss, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [menu]);
  useEffect(() => setMenu(null), [revision]);
  const [nameRevision, setNameRevision] = useState(0);
  useEffect(() => {
    if (workspacePending) return;
    const controller = new AbortController();
    let listRevision = "";
    async function pages(archived: boolean) {
      const rows: ThreadRow[] = [];
      let nextRevision = listRevision;
      let cursor: string | null = null;
      do {
        const suffix: string = cursor ? "&cursor=" + encodeURIComponent(cursor) : listRevision ? "&since=" + encodeURIComponent(listRevision) : "";
        const page: { data: ThreadRow[]; nextCursor: string | null; revision?: string; unchanged?: boolean } = await api("/api/threads?archived=" + archived + suffix, { signal: controller.signal });
        if (page.unchanged) return null;
        if (page.revision) nextRevision = page.revision;
        rows.push(...page.data);
        cursor = page.nextCursor;
      } while (cursor && !controller.signal.aborted);
      if (!controller.signal.aborted) listRevision = nextRevision;
      return rows;
    }
    let stopped = false;
    let running = false;
    let timer: number | undefined;
    async function reload() {
      if (stopped || running) return;
      if (timer) clearTimeout(timer);
      running = true;
      const selectedAtStart = new Set(selectionRef.current.selected);
      try {
        const previouslyLoaded = Boolean(listRevision);
        const active = await pages(false);
        if (stopped || !active) return;
        if (previouslyLoaded) window.dispatchEvent(new Event("workflow-external-changed"));
        const next = groupThreads(active);
        const activeIds = new Set(active.map(thread => thread.id));
        const selection = selectionRef.current;
        const remaining = selection.selected.filter(id => !selectedAtStart.has(id) || activeIds.has(id));
        if (!selection.busy && remaining.length !== selection.selected.length) {
          await selection.onChange(remaining);
          if (stopped) return;
        }
        setRoots(next);
        setError("");
      } catch (e) {
        if (!stopped) setError(e instanceof Error ? e.message : "刷新会话失败");
      } finally {
        running = false;
        if (!stopped) {
          setLoading(false);
          timer = window.setTimeout(() => {
            if (document.visibilityState === "visible") void reload();
            else timer = window.setTimeout(resume, 15000);
          }, 15000);
        }
      }
    }
    function resume() {
      if (document.visibilityState === "visible") void reload();
    }
    setLoading(true);
    void reload();
    window.addEventListener("workflow-threads-changed", resume);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      stopped = true;
      controller.abort();
      if (timer) clearTimeout(timer);
      window.removeEventListener("workflow-threads-changed", resume);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [revision, nameRevision, workspacePending]);

  async function select(ids: string[], focusRoot?: string) {
    selectionRef.current.busy = true;
    setMenu(null); setBusy(true); setError("");
    try { await onChange(ids, focusRoot); }
    catch (e) { setError(e instanceof Error ? e.message : "打开会话树失败"); }
    finally { selectionRef.current.busy = false; setBusy(false); }
  }
  async function locate(root: Root, end: "head" | "tail") {
    setMenu(null); setBusy(true); setError("");
    try { await onLocate(root.thread.id, root.members, end); }
    catch (e) { setError(e instanceof Error ? e.message : "定位根会话失败"); }
    finally { setBusy(false); }
  }

  async function archive(threadId: string, entireTree: boolean) {
    if (selectionRef.current.busy) return;
    setMenu(null); setBusy(true); selectionRef.current.busy = true; setError("");
    try {
      const result = await api<{ archived: string[]; failures: Array<{ threadId: string; error: string }> }>(
        "/api/threads/" + encodeURIComponent(threadId) + "/archive",
        { method: "POST", body: JSON.stringify({ entireTree }) });
      const hidden = new Set(result.archived);
      await selectionRef.current.onChange(selectionRef.current.selected.filter(id => !hidden.has(id)));
      if (result.failures.length) setError("部分会话归档失败：" + result.failures.map(item => item.error).join("；"));
    } catch (e) { setError(e instanceof Error ? e.message : "归档失败"); }
    finally {
      selectionRef.current.busy = false; setBusy(false);
      setNameRevision(value => value + 1);
    }
  }

  function rename(root: Root) {
    setMenu(null); setRenaming(root); setDraftName(root.thread.name || root.thread.preview || "");
  }
  async function saveName() {
    const root = renaming;
    const name = draftName.trim();
    if (!root || !name || savingName) return;
    setSavingName(true);
    try {
      await api("/api/threads/" + encodeURIComponent(root.thread.id) + "/name", { method: "PATCH", body: JSON.stringify({ name }) });
      setNameRevision((value) => value + 1);
      await onRenamed(); setRenaming(undefined);
    } catch (e) { setError(e instanceof Error ? e.message : "重命名失败"); }
    finally { setSavingName(false); }
  }

  async function openDesktop() {
    if (!selectedThreadId || openingDesktop) return;
    setOpeningDesktop(true); setError("");
    try {
      await api("/api/threads/" + encodeURIComponent(selectedThreadId) + "/open-desktop", { method: "POST" });
    } catch (e) { setError(e instanceof Error ? e.message : "打开 Desktop 会话失败"); }
    finally { setOpeningDesktop(false); }
  }

  const allIds = roots.flatMap((root) => root.members);
  const filtered = roots.filter(({ thread }) => (thread.name || thread.preview || "").toLowerCase().includes(query.trim().toLowerCase()));
  return <aside className="session-picker">
    {menu && createPortal(<div ref={menuRef} className="session-context-menu" role="menu" aria-label="会话操作" style={{ left: menu.x, top: menu.y }} onContextMenu={(event) => event.preventDefault()}>
      {menu.root && <button type="button" role="menuitem" onClick={() => rename(menu.root!)}><span aria-hidden="true">✎</span>重命名</button>}
      {menu.root && <button type="button" role="menuitem" disabled={busy} onClick={() => void locate(menu.root!, "head")}><span aria-hidden="true">↖</span>定位头部节点</button>}
      {menu.root && <button type="button" role="menuitem" disabled={busy} onClick={() => void locate(menu.root!, "tail")}><span aria-hidden="true">↘</span>定位根会话（尾部）</button>}
      <button type="button" role="menuitem" className="archive-action" disabled={busy} onClick={() => void archive(menu.id, Boolean(menu.root))}><span aria-hidden="true">▣</span>{menu.root ? "归档整棵会话树" : "归档此分支会话"}</button>
    </div>, document.body)}
    {renaming && <form className="rename-form" onSubmit={(event) => { event.preventDefault(); void saveName(); }}>
      <label>根会话名称<input autoFocus value={draftName} maxLength={120} onChange={(event) => setDraftName(event.target.value)} /></label>
      <button disabled={savingName || !draftName.trim()}>保存</button><button type="button" disabled={savingName} onClick={() => setRenaming(undefined)}>取消</button>
    </form>}
    <div className="section-heading"><div><small>工作区</small><strong>根会话</strong></div><span className="count">{roots.length}</span></div>
    <button className="open-desktop-thread" disabled={openingDesktop || !selectedThreadId} onClick={() => void openDesktop()}>{openingDesktop ? "正在打开…" : "在 Desktop 打开对话 ↗"}</button>
    <label className="search"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索根会话" /></label>
    <div className="root-session-menu">
      <button disabled={loading || busy || !allIds.length || allIds.every((id) => selected.includes(id))} onClick={() => void select(allIds)}>全选根会话</button>
      <button disabled={busy || !selected.length} onClick={() => void select([])}>取消全选</button>
    </div>
    <div className="session-list"><SkeletonContent loading={loading || workspacePending} kind="list">
      {error && <div className="inline-error" role="alert">{error}</div>}
      {filtered.map((root) => <div key={root.thread.id} className="root-session">
        <button className={"session-row" + (root.members.some((id) => selected.includes(id)) ? " checked" : "")}
          disabled={busy} aria-pressed={root.members.every((id) => selected.includes(id))} onClick={() => {
            const members = new Set(root.members);
            void select(root.members.every((id) => selected.includes(id))
              ? selected.filter((id) => !members.has(id))
              : [...new Set([...selected, ...root.members])], root.members.every((id) => selected.includes(id)) ? undefined : root.thread.id);
          }}
          onContextMenu={(event) => { event.preventDefault(); if (!root.unresolved && !busy) setMenu({ id: root.thread.id, root, x: event.clientX, y: event.clientY }); }}>
          <span className="session-copy"><b>{root.thread.name || root.thread.preview || "未命名会话"}</b>
          <small>{root.unresolved ? "来源未确认 · " : ""}{root.members.length - 1} 个分支</small></span>
        </button>
        {root.branches.length > 0 && <button className="branch-toggle" aria-expanded={expanded.includes(root.thread.id)} onClick={() => setExpanded((ids) => ids.includes(root.thread.id) ? ids.filter((id) => id !== root.thread.id) : [...ids, root.thread.id])}>{expanded.includes(root.thread.id) ? "收起分支" : "展开分支"}</button>}
        {expanded.includes(root.thread.id) && <div className="branch-choices">{root.branches.map((branch) => <label key={branch.id} onContextMenu={(event) => { event.preventDefault(); if (!busy) setMenu({ id: branch.id, x: event.clientX, y: event.clientY }); }}><input type="checkbox" disabled={busy} checked={selected.includes(branch.id)} onChange={(event) => void select(event.target.checked ? [...selected, branch.id] : selected.filter((id) => id !== branch.id))} /><span>{branch.name || branch.preview || "未命名分支"}</span></label>)}</div>}
      </div>)}
      {!filtered.length && <div className="empty-list">{loading ? "正在读取会话…" : "没有匹配的根会话"}</div>}
    </SkeletonContent></div>
    <footer>点击根会话选择整棵树，展开后可单独勾选分支。</footer>
  </aside>;
}
