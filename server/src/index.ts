#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { resolve, isAbsolute } from "node:path";
import { stat, readFile } from "node:fs/promises";
import { AppServerClient } from "./app-server-client.js";
import { ApprovalRouter } from "./approval-router.js";
import { WorkbenchServer } from "./http-server.js";
import { initialWorkspace } from "./runtime-config.js";
import { fileURLToPath } from "node:url";

const server = new McpServer({ name: "codex-node-workflow", version: "0.1.50" });
const app = new AppServerClient();
const approvals = new ApprovalRouter(app);
const workbenches = new Map<string, WorkbenchServer>();
const allWorkbenches = new Set<WorkbenchServer>();
let shuttingDown = false;
function createWorkbench() {
  if (shuttingDown) throw new Error("Node Workflow is closing");
  const workbench = new WorkbenchServer(app, approvals, staticRoot);
  allWorkbenches.add(workbench);
  return workbench;
}
const pluginRoot = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const staticRoot = resolve(pluginRoot, "dist", "web");
server.registerTool("open_node_workflow", {
  description: "Open the local Codex conversation node workbench for an absolute workspace path.",
  inputSchema: { workspacePath: z.string().min(1) },
}, async ({ workspacePath }) => {
  if (!isAbsolute(workspacePath)) throw new Error("workspacePath must be absolute");
  const cwd = resolve(workspacePath);
  const info = await stat(cwd);
  if (!info.isDirectory()) throw new Error("workspacePath must be a directory");
  const key = cwd.replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
  let workbench = workbenches.get(key);
  if (!workbench) { workbench = createWorkbench(); workbenches.set(key, workbench); }
  const result = await workbench.open(cwd);
  return { content: [{ type: "text", text: `Node workflow opened for ${result.workspace}: ${result.url}` }] };
});

const desktopUri = "ui://node-workflow/desktop-v0.1.50.html";
let desktopWorkbench: Promise<WorkbenchServer> | undefined;
function getDesktopWorkbench() {
  return desktopWorkbench ??= (async () => {
    const cwd = await initialWorkspace(app);
    const workbench = createWorkbench();
    await workbench.startEmbedded(cwd);
    return workbench;
  })().catch(error => { desktopWorkbench = undefined; throw error; });
}

server.registerResource("desktop-legacy-38", "ui://node-workflow/desktop-v0.1.38.html", {}, async (uri) => readDesktopResource(uri.href));

const desktopRoot = resolve(pluginRoot, "dist", "desktop");
let desktopHtml: Promise<string> | undefined;
async function buildDesktopHtml() {
  const index = await readFile(resolve(desktopRoot, "index.html"), "utf8");
  const scriptPath = index.match(/src="([^"]+\.js)"/)?.[1];
  const cssPath = index.match(/href="([^"]+\.css)"/)?.[1];
  if (!scriptPath || !cssPath) throw new Error("Missing Desktop build assets");
  const [script, css] = await Promise.all([
    readFile(resolve(desktopRoot, scriptPath.replace(/^\//, "")), "utf8"),
    readFile(resolve(desktopRoot, cssPath.replace(/^\//, "")), "utf8"),
  ]);
  const boot = index.match(/<!--boot-start-->([\s\S]*?)<!--boot-end-->/)?.[1] || "";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replace(/<\/style/gi, "<\\/style")}</style></head><body><div id="root">${boot}</div><script type="module">${script.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
}
async function readDesktopResource(uri: string) {
  desktopHtml ??= buildDesktopHtml().catch(error => { desktopHtml = undefined; throw error; });
  return { contents: [{ uri, mimeType: "text/html;profile=mcp-app", text: await desktopHtml }] };
}
server.registerResource("node-workflow-desktop", desktopUri, {
  mimeType: "text/html;profile=mcp-app",
}, () => readDesktopResource(desktopUri));
// Desktop can retain the last successful tool metadata while the plugin is upgraded.
for (const version of ["0.1.34", "0.1.35", "0.1.36", "0.1.37", "0.1.39", "0.1.40", "0.1.41", "0.1.42"]) {
  const uri = `ui://node-workflow/desktop-v${version}.html`;
  server.registerResource(`node-workflow-desktop-compat-${version}`, uri, {
    mimeType: "text/html;profile=mcp-app",
  }, () => readDesktopResource(uri));
}

server.registerTool("node_workflow_desktop", {
  title: "Node Workflow",
  description: "Open the complete Node Workflow conversation canvas inside Desktop.",
  inputSchema: {},
  annotations: { readOnlyHint: true },
  _meta: { ui: { resourceUri: desktopUri }, "openai/ui": { entrypoints: [{ type: "global" }] } },
}, async () => ({ content: [{ type: "text", text: "Node Workflow" }] }));

server.registerTool("node_workflow_desktop_api", {
  description: "Internal API for the Node Workflow Desktop app.",
  inputSchema: { path: z.string().startsWith("/api/"), method: z.enum(["GET", "POST", "PUT", "PATCH"]), body: z.string().max(46000000).optional() },
  _meta: { ui: { visibility: ["app"] } },
}, async ({ path, method, body }) => {
  if (shuttingDown) throw new Error("Node Workflow is closing");
  const workbench = await getDesktopWorkbench();
  const value = await workbench.desktopRequest(path, method, body);
  return { structuredContent: { value }, content: [] };
});

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  await Promise.allSettled([...allWorkbenches].map(workbench => workbench.close()).concat(app.close()));
  process.exit(0);
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
process.stdin.once("end", () => void shutdown());
server.server.onclose = () => { void shutdown(); };
await server.connect(new StdioServerTransport());
