// Some MCP hosts use an opaque iframe origin and deny localStorage entirely.
const sessionPreferences = new Map<string, string>();
export function readPreference(key: string) {
  try { return window.localStorage.getItem(key) || sessionPreferences.get(key) || ""; }
  catch { return sessionPreferences.get(key) || ""; }
}
export function savePreference(key: string, value: string) {
  sessionPreferences.set(key, value);
  try { window.localStorage.setItem(key, value); } catch { /* Keep the in-memory preference. */ }
}
export function clearPreference(key: string) {
  sessionPreferences.delete(key);
  try { window.localStorage.removeItem(key); } catch { /* Keep the in-memory preference. */ }
}
