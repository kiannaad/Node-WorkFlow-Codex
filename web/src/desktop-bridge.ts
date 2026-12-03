type RpcResult = { result?: unknown; error?: { message: string } };
const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
let nextId = 1;
let ready: Promise<void> | undefined;

export const embedded = window.parent !== window;

function request(method: string, params: unknown): Promise<unknown> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("Desktop 请求超时")); }, 60000);
    pending.set(id, { resolve, reject, timer });
    window.parent.postMessage({ jsonrpc: "2.0", id, method, params }, "*");
  });
}

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.data?.jsonrpc !== "2.0") return;
  const waiting = pending.get(event.data.id);
  if (!waiting) return;
  pending.delete(event.data.id);
  clearTimeout(waiting.timer);
  const message = event.data as RpcResult;
  if (message.error) waiting.reject(new Error(message.error.message));
  else waiting.resolve(message.result);
});

function initialize() {
  return ready ??= request("ui/initialize", {
    appInfo: { name: "Node Workflow", version: "0.1.36" },
    appCapabilities: {}, protocolVersion: "2026-01-26",
  }).then(() => {
    window.parent.postMessage({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} }, "*");
  });
}

export async function desktopApi<T>(path: string, init: RequestInit): Promise<T> {
  await initialize();
  if (init.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const result = await request("tools/call", {
    name: "node_workflow_desktop_api",
    arguments: { path, method: init.method || "GET", body: typeof init.body === "string" ? init.body : undefined },
  }) as { isError?: boolean; structuredContent?: { value?: T }; content?: Array<{ text?: string }> };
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
