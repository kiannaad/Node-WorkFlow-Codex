type Result = { threadId: string; turnId: string; action?: string };
type Entry = { cwd: string; fingerprint: string; started: number; status: "pending" | "completed" | "failed"; result?: Result; error?: string; promise: Promise<Result> };
export class CreationOperations {
  private retired = new Set<string>();
  private retire(id: string) { this.entries.delete(id); this.retired.add(id); if (this.retired.size > 4096) this.retired.delete(this.retired.values().next().value!); }
  private entries = new Map<string, Entry>();
  lookup(id: string) {
    const entry = this.entries.get(id);
    return entry ? { cwd: entry.cwd, status: entry.status, result: entry.result, error: entry.error } : undefined;
  }
  run(id: unknown, cwd: string, fingerprint: string, work: () => Promise<Result>): Promise<Result> {
    if (id === undefined) return work();
    if (typeof id !== "string" || !/^[a-zA-Z0-9-]{16,100}$/.test(id)) return Promise.reject(new Error("Invalid creation request ID"));
    if (this.retired.has(id)) return Promise.reject(new Error("创建记录已过期，请先检查会话列表，不能重发原任务"));
    const existing = this.entries.get(id);
    if (existing) {
      if (existing.cwd !== cwd || existing.fingerprint !== fingerprint) return Promise.reject(new Error("Creation request ID does not match its original input"));
      return existing.promise;
    }
    for (const [key, entry] of this.entries) if (entry.status !== "pending" && Date.now() - entry.started > 3600000) this.retire(key);
    if (this.entries.size >= 256) { const oldest = [...this.entries].find(([, entry]) => entry.status !== "pending"); if (oldest) this.retire(oldest[0]); }
    if (this.entries.size >= 256) return Promise.reject(new Error("创建记录已满，请先检查现有任务，稍后重试"));
    const promise = Promise.resolve().then(work);
    const entry: Entry = { cwd, fingerprint, status: "pending", started: Date.now(), promise };
    this.entries.set(id, entry);
    void promise.then(result => { entry.status = "completed"; entry.result = result; }, error => { entry.status = "failed"; entry.error = error instanceof Error ? error.message : String(error); });
    return promise;
  }
}
