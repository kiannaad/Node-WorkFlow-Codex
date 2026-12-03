import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import mermaid from "mermaid";

mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict", suppressErrorRendering: true });
let serial = 0;
const rendered = new Map<string, Promise<string>>();
function render(source: string) {
  const previous = rendered.get(source);
  if (previous) return previous;
  const result = mermaid.render(`workflow-diagram-${++serial}`, source).then(({ svg }) => svg);
  rendered.set(source, result);
  if (rendered.size > 24) rendered.delete(rendered.keys().next().value!);
  void result.catch(() => { if (rendered.get(source) === result) rendered.delete(source); });
  return result;
}

export default function MermaidDiagram({ source }: { source: string }) {
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  useEffect(() => {
    let active = true;
    setSvg(""); setError("");
    void render(source).then(svg => {
      if (active) setSvg(svg);
    }).catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [source]);
  useEffect(() => {
    if (!expanded) return;
    dialog.current?.showModal();
    return () => { dialog.current?.close(); trigger.current?.focus(); };
  }, [expanded]);
  const reset = () => { setScale(1); setOffset({ x: 0, y: 0 }); };
  const zoom = (factor: number) => setScale(value => Math.min(8, Math.max(.25, value * factor)));
  if (error) return <div className="diagram-error" role="status">图表渲染失败，原始内容已保留。<details><summary>查看源码与错误</summary><pre>{source}</pre><pre>{error}</pre></details></div>;
  if (!svg) return <div role="status">正在渲染图表…</div>;
  return <div className="mermaid-diagram">
    <button ref={trigger} className="diagram-preview" aria-label="单独浏览图表" onClick={() => { reset(); setExpanded(true); }}><span dangerouslySetInnerHTML={{ __html: svg }} /><small>点击放大浏览</small></button>
    {expanded && createPortal(<dialog ref={dialog} className="diagram-dialog" aria-label="图表独立浏览" onCancel={() => setExpanded(false)} onClose={() => setExpanded(false)}>
      <header><strong>图表浏览</strong><button aria-label="缩小" onClick={() => zoom(1 / 1.25)}>−</button><span>{Math.round(scale * 100)}%</span><button aria-label="放大" onClick={() => zoom(1.25)}>＋</button><button onClick={reset}>适配视图</button><button autoFocus onClick={() => setExpanded(false)}>关闭</button></header>
      <div className="diagram-viewport" onWheel={event => { event.preventDefault(); zoom(event.deltaY < 0 ? 1.1 : 1 / 1.1); }}
        onPointerDown={event => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); drag.current = { x: event.clientX, y: event.clientY, left: offset.x, top: offset.y }; }}
        onPointerMove={event => { if (drag.current) setOffset({ x: drag.current.left + event.clientX - drag.current.x, y: drag.current.top + event.clientY - drag.current.y }); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <div className="diagram-transform" style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }} dangerouslySetInnerHTML={{ __html: svg }} />
      </div><footer>滚轮缩放 · 拖动平移 · Esc 关闭</footer>
    </dialog>, document.body)}
  </div>;
}
