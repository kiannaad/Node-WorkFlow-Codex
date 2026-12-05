import { useEffect, useRef } from "react";

export default function GuidePanel({ onClose }: { onClose(): void }) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeButton.current?.focus();
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onClose]);

  return <div className="guide-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="guide-panel" role="dialog" aria-modal="true" aria-labelledby="guide-title">
      <header className="guide-header"><div><small>NODE WORKFLOW / 使用说明</small><h2 id="guide-title">把对话看成一棵树</h2></div><button ref={closeButton} className="guide-close" type="button" aria-label="关闭使用说明" onClick={onClose}>×</button></header>
      <div className="guide-body">
        <p className="guide-lead">这里是 Codex 会话的可视化工作台。真实聊天仍保存在 Codex 中；画布把提问、回答和从历史产生的分支连接起来，方便回看与继续。</p>
        <div className="guide-map" aria-label="根会话、节点与分支关系示意"><span>根会话</span><b>→</b><span>节点 T1</span><b>→</b><span>节点 T2</span><b>↘</b><span>分支节点</span></div>
        <div className="guide-concepts">
          <article><strong>根会话</strong><p>一棵树的起点。左侧只列根会话；点它可加载整棵树，右键可重命名、定位头尾或归档。</p></article>
          <article><strong>轮次节点</strong><p>一次提问和它的最终回答。点画布节点，在右侧阅读完整回答；同一聊天可以有多个轮次节点。</p></article>
          <article><strong>分支</strong><p>从历史节点继续时形成新的聊天路径。从当前会话最后一个已结束节点继续，默认仍在原聊天里。</p></article>
        </div>
        <section className="guide-steps"><h3>从这里开始</h3><ol>
          <li><b>选工作区与根会话</b><span>顶部切换 Codex 已有工作区，左侧点击根会话加载其节点树。</span></li>
          <li><b>读回答，找位置</b><span>点击节点看右侧最终回答；右键根会话可直接定位头部或最长路径的尾部。</span></li>
          <li><b>继续或另开分支</b><span>点节点的 ＋ 输入问题。历史节点会另开分支；末尾节点默认续写原聊天，也可勾选强制分支。</span></li>
          <li><b>用引用与附件</b><span>输入 / 或 @ 选择技能与插件；附件可拖入、选择或粘贴。未发送文字会保存，重新打开需重选附件。</span></li>
        </ol></section>
        <aside className="guide-note"><strong>使用前知道</strong><p>画布标题、摘要与位置可单独编辑。创建、续写、分支和归档会作用于真实 Codex 聊天。精确标题模式会让 Desktop 原始回答显示 JSON，按需开启；切换模式不会改动已有节点。</p></aside>
      </div>
      <footer className="guide-footer"><span>随时可从顶部“使用说明”重新打开</span><button type="button" onClick={onClose}>开始使用</button></footer>
    </section>
  </div>;
}
