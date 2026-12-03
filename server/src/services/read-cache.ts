// Bounded cache that also shares in-flight reads. Rejected/stale reads never repopulate it.
export class ReadCache<T> {
  private entries = new Map<string, { expires: number; value: Promise<T> }>();
  constructor(private limit: number) {}
  get(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const previous = this.entries.get(key);
    if (previous && previous.expires > Date.now()) return previous.value;
    const entry = { expires: Infinity, value: Promise.resolve().then(load) };
    this.entries.delete(key);
    this.entries.set(key, entry);
    if (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
    void entry.value.then(() => {
      if (this.entries.get(key) === entry) entry.expires = Date.now() + ttl;
    }, () => { if (this.entries.get(key) === entry) this.entries.delete(key); });
    return entry.value;
  }
  clear() { this.entries.clear(); }
  deleteWhere(predicate: (key: string) => boolean) {
    for (const key of this.entries.keys()) if (predicate(key)) this.entries.delete(key);
  }
}
