export type ComposerEntry = { id: string; name: string; label: string; description: string; kind: "skill" | "mention"; path: string };
type Source = { request<T>(method: string, params: Record<string, unknown>): Promise<T> };
export async function composerCatalog(source: Source, cwd: string): Promise<ComposerEntry[]> {
  const [skills, plugins] = await Promise.all([
    source.request<{ data: Array<{ skills: Array<{ name: string; description: string; shortDescription?: string; path: string; enabled: boolean; interface?: { displayName?: string; shortDescription?: string } }> }> }>("skills/list", { cwds: [cwd] }),
    source.request<{ marketplaces: Array<{ plugins: Array<{ id: string; name: string; installed: boolean; enabled: boolean; disabledReason?: string; interface?: { displayName?: string; shortDescription?: string } }> }> }>("plugin/list", { cwds: [cwd] }),
  ]);
  const entries = new Map<string, ComposerEntry>();
  for (const group of skills.data) for (const skill of group.skills) {
    if (!skill.enabled) continue;
    const id = `skill:${skill.name.toLowerCase()}`;
    if (!entries.has(id)) entries.set(id, { id, name: skill.name, label: skill.interface?.displayName || skill.name, description: skill.interface?.shortDescription || skill.shortDescription || skill.description, kind: "skill", path: skill.path });
  }
  for (const market of plugins.marketplaces) for (const plugin of market.plugins) {
    if (!plugin.installed || !plugin.enabled || plugin.disabledReason) continue;
    const id = `plugin:${plugin.name.toLowerCase()}`;
    if (!entries.has(id)) entries.set(id, { id, name: plugin.name, label: plugin.interface?.displayName || plugin.name, description: plugin.interface?.shortDescription || "已启用插件", kind: "mention", path: `plugin://${plugin.id}` });
  }
  return [...entries.values()];
}
export function findComposerEntry(name: string, prefix: string, entries: ComposerEntry[]) {
  const matching = entries.filter(entry => entry.name.toLowerCase() === name.toLowerCase());
  return prefix === "/" ? matching.find(entry => entry.kind === "skill") : matching.find(entry => entry.kind === "mention") || matching[0];
}
export function composerReferences(prompt: string, entries: ComposerEntry[]) {
  const selected = new Map<string, ComposerEntry>();
  for (const match of prompt.matchAll(/(?:^|\s)([/@])([\p{L}\p{N}_:.-]+)/gu)) {
    const entry = findComposerEntry(match[2], match[1], entries);
    if (entry) selected.set(entry.id, entry);
  }
  return [...selected.values()].map(entry => ({ type: entry.kind, name: entry.name, path: entry.path }));
}
