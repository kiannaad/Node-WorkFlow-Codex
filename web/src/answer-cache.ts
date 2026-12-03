import { api } from "./api.js";
export type ItemEntry = { item: Record<string, unknown>; turnId: string };
const answers = new Map<string, { expires: number; promise: Promise<ItemEntry[]> }>();
function invalidate(event: Event) {
  const id = (event as CustomEvent<{ threadId?: string }>).detail?.threadId;
  for (const key of answers.keys()) if (!id || key.startsWith(id + "\0")) answers.delete(key);
}
window.addEventListener("workflow-threads-changed", invalidate);
window.addEventListener("workflow-external-changed", invalidate);

export function readAnswer(threadId: string, turnId: string, status?: string) {
  const key = threadId + "\0" + turnId;
  const previous = answers.get(key);
  if (status === "completed" && previous && previous.expires > Date.now()) return previous.promise;
  const promise = api<{ data?: ItemEntry[] }>(`/api/threads/${encodeURIComponent(threadId)}/turns/${encodeURIComponent(turnId)}/answer`).then(result => result.data || []);
  if (status !== "completed") return promise;
  const entry = { expires: Infinity, promise };
  answers.delete(key); answers.set(key, entry);
  if (answers.size > 64) answers.delete(answers.keys().next().value!);
  void promise.then(items => {
    if (answers.get(key) !== entry) return;
    if (!items.length) answers.delete(key);
    else entry.expires = Date.now() + 15000;
  }, () => { if (answers.get(key) === entry) answers.delete(key); });
  return promise;
}
