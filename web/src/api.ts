import { embedded, desktopApi } from "./desktop-bridge.js";
export { embedded };
let token = "";
export function takeToken() {
  if (embedded) return;
  const match = location.hash.match(/(?:^#|&)token=([a-f0-9]{32,})/i);
  if (match) token = match[1];
  if (token) sessionStorage.setItem("node-workflow-token", token);
  history.replaceState(null, "", location.pathname + location.search);
  token ||= sessionStorage.getItem("node-workflow-token") || "";
}
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (embedded) return desktopApi<T>(path, init);
  const response = await fetch(path, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}), ...init.headers } });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((value as { error?: string }).error || `HTTP ${response.status}`);
  return value as T;
}
