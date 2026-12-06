import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function parseLocalFileLocation(raw: string) {
  let path = raw.trim();
  let line: number | undefined;
  let column: number | undefined;
  const fragment = /#L(\d+)(?:C(\d+))?(?:-L\d+)?$/i.exec(path);
  if (fragment) {
    line = Number(fragment[1]); column = fragment[2] ? Number(fragment[2]) : undefined;
    path = path.slice(0, fragment.index);
  } else {
    const suffix = /:(\d+)(?::(\d+))?$/.exec(path);
    if (suffix) { line = Number(suffix[1]); column = suffix[2] ? Number(suffix[2]) : undefined; path = path.slice(0, suffix.index); }
  }
  if (line !== undefined && (!Number.isSafeInteger(line) || line < 1 || line > 10_000_000)) throw new Error("无效的代码行号");
  if (column !== undefined && (!Number.isSafeInteger(column) || column < 1 || column > 10_000_000)) throw new Error("无效的代码列号");
  path = path.split("#")[0];
  path = /^file:\/\/\//i.test(path) ? fileURLToPath(path) : decodeURIComponent(path).replace(/^\/(?=[A-Za-z]:)/, "");
  return { path, line, column };
}

export function findCodeExecutable(env = process.env) {
  const candidates = [
    ...(env.PATH || "").split(delimiter).filter(Boolean).flatMap(folder => [join(folder, "Code.exe"), resolve(folder, "..", "Code.exe")]),
    env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe"),
    env.ProgramFiles && join(env.ProgramFiles, "Microsoft VS Code", "Code.exe"),
    env["ProgramFiles(x86)"] && join(env["ProgramFiles(x86)"], "Microsoft VS Code", "Code.exe"),
  ].filter((candidate): candidate is string => Boolean(candidate));
  const direct = candidates.find(candidate => existsSync(candidate));
  if (direct) return direct;
  for (const hive of ["HKCU", "HKLM"]) {
    try {
      const output = execFileSync(join(env.SystemRoot || "C:\\Windows", "System32", "reg.exe"),
        ["query", `${hive}\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Code.exe`, "/ve"],
        { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
      const match = /REG_(?:EXPAND_)?SZ\s+([^\r\n]*?Code\.exe)/i.exec(output);
      if (match && existsSync(match[1].trim())) return match[1].trim();
    } catch { /* registry entry absent */ }
  }
  return undefined;
}

export function isCodeFile(path: string) {
  return /\.(?:[cm]?[jt]sx?|jsonc?|md|css|scss|html?|vue|svelte|py|rs|go|java|c|cc|cpp|h|hpp|cs|sh|ps1|sql|ya?ml|toml)$/i.test(path);
}
