import { useEffect, useState, type ReactNode } from "react";

export default function SkeletonContent({ loading, kind, children }: { loading: boolean; kind: "list" | "answer"; children: ReactNode }) {
  const [visible, setVisible] = useState(loading);
  useEffect(() => {
    if (loading) { setVisible(true); return; }
    const timer = window.setTimeout(() => setVisible(false), 180);
    return () => clearTimeout(timer);
  }, [loading]);
  return <div className={`skeleton-host ${kind}`} aria-busy={loading}>
    <div className={`skeleton-content ${loading ? "is-loading" : ""}`} inert={loading} aria-hidden={loading}>{children}</div>
    {(loading || visible) && <div className={`skeleton-cover ${loading ? "" : "is-leaving"}`} role="status" aria-label={kind === "list" ? "正在加载会话列表" : "正在加载回答"}>
      {Array.from({ length: kind === "list" ? 6 : 4 }, (_, group) => <div className="skeleton-group" key={group} aria-hidden="true">
        <span className="skeleton-bar" style={{ width: `${[82, 64, 91, 72, 86, 58][group]}%` }} />
        <span className="skeleton-bar" style={{ width: `${[51, 86, 63, 90, 46, 74][group]}%` }} />
        {kind === "answer" && <span className="skeleton-bar" style={{ width: `${[71, 43, 80, 56][group]}%` }} />}
      </div>)}
    </div>}
  </div>;
}
