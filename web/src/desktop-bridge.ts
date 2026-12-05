type RpcResult = { result?: unknown; error?: { message: string } };
const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout>; cleanup(): void }>();
let nextId = 1;
let ready: Promise<void> | undefined;

export const embedded = window.parent !== window;

let closed = false;
const abortError = () => new DOMException("Desktop 页面已关闭或请求已取消", "AbortError");
function closeBridge() {
  closed = true;
  ready = undefined;
  for (const waiting of pending.values()) { clearTimeout(waiting.timer); waiting.cleanup(); waiting.reject(abortError()); }
  pending.clear();
}
window.addEventListener("pagehide", closeBridge);
window.addEventListener("pageshow", () => { closed = false; });

function request(method: string, params: unknown, signal?: AbortSignal | null): Promise<unknown> {
  if (closed || signal?.aborted) return Promise.reject(abortError());
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const cleanup = () => signal?.removeEventListener("abort", cancel);
    const cancel = () => { const entry = pending.get(id); if (!entry) return; pending.delete(id); clearTimeout(entry.timer); cleanup(); reject(abortError()); };
    const timer = setTimeout(() => { pending.delete(id); cleanup(); reject(new Error("Desktop 请求超时")); }, 60000);
    pending.set(id, { resolve, reject, timer, cleanup });
    signal?.addEventListener("abort", cancel, { once: true });
    try { window.parent.postMessage({ jsonrpc: "2.0", id, method, params }, "*"); }
    catch (error) { pending.delete(id); clearTimeout(timer); cleanup(); reject(error); }
  });
}

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.data?.jsonrpc !== "2.0") return;
  if (event.data.method === "ui/resource-teardown") {
    closeBridge();
    if (event.data.id !== undefined) window.parent.postMessage({ jsonrpc: "2.0", id: event.data.id, result: {} }, "*");
    return;
  }
  const waiting = pending.get(event.data.id);
  if (!waiting) return;
  pending.delete(event.data.id);
  clearTimeout(waiting.timer);
  waiting.cleanup();
  const message = event.data as RpcResult;
  if (message.error) waiting.reject(new Error(message.error.message));
  else waiting.resolve(message.result);
});

function initialize() {
  return ready ??= request("ui/initialize", {
    appInfo: { name: "Node Workflow", version: "0.1.44" },
    appCapabilities: {}, protocolVersion: "2026-01-26",
  }).then(() => {
    if (closed) throw abortError();
    window.parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} }, "*");
  });
}

export async function desktopApi<T>(path: string, init: RequestInit): Promise<T> {
  if (closed || init.signal?.aborted) throw abortError();
  const initialization = initialize();
  if (init.signal) {
    const signal = init.signal;
    await new Promise<void>((resolve, reject) => {
      const cancel = () => { signal.removeEventListener("abort", cancel); reject(abortError()); };
      signal.addEventListener("abort", cancel, { once: true });
      initialization.then(() => { signal.removeEventListener("abort", cancel); resolve(); }, error => { signal.removeEventListener("abort", cancel); reject(error); });
      if (signal.aborted) cancel();
    });
  } else await initialization;
  if (init.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const result = await request("tools/call", {
    name: "node_workflow_desktop_api",
    arguments: { path, method: init.method || "GET", body: typeof init.body === "string" ? init.body : undefined },
  }, init.signal) as { isError?: boolean; structuredContent?: { value?: T }; content?: Array<{ text?: string }> };
  if (init.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (result.isError) throw new Error(result.content?.find(item => item.text)?.text || "Desktop 请求失败");
  if (!result.structuredContent || !("value" in result.structuredContent)) throw new Error("Desktop 返回了无效结果");
  return result.structuredContent.value as T;
}


export async function openDesktopLink(url: string) {
  if (!/^https?:\/\//i.test(url)) throw new Error("不支持的网页地址");
  await initialize();
  await request("ui/open-link", { url });
}
