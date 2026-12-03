import { useEffect, useState } from "react";

// Capture before React replaces the static bootstrap. Both views share one inline asset.
const prayingGirl = document.querySelector<HTMLImageElement>("[data-prayer-sprite]")?.src;

export default function LoadingScreen({ phase, error, onRetry }: { phase: string; error?: string; onRetry(): void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), 10000);
    return () => clearTimeout(timer);
  }, [phase, error]);
  return <div className="workbench-loading" aria-busy={!error}>
    <div className={`prayer-card ${error ? "prayer-paused" : ""}`}>
      <img className="prayer-sprite" src={prayingGirl} alt="黑发白裙少女闭眼祈祷" width="180" height="200" />
      <h2>{error ? "暂时未能打开工作台" : "少女祈祷中…"}</h2>
      {!error && <div className="prayer-progress" role="progressbar" aria-label="工作台加载中"><span /></div>}
      <p role={error ? "alert" : "status"}>{error || phase}</p>
      {!error && slow && <small>加载时间较长，仍在等待服务响应…</small>}
      {error && <button className="primary-button" onClick={onRetry}>重试</button>}
    </div>
  </div>;
}
