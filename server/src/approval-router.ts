import type { AppServerClient, ApprovalRequest, Decision } from "./app-server-client.js";
import { EventEmitter } from "node:events";

export class ApprovalRouter extends EventEmitter {
  private waiting = new Map<string, ApprovalRequest>();
  private timer = new Map<string, NodeJS.Timeout>();
  constructor(private app: AppServerClient, timeoutMs = 10 * 60_000) {
    super();
    app.on("approval", (request: ApprovalRequest) => {
      const id = String(request.id);
      this.waiting.set(id, request);
      const timer = setTimeout(() => this.respond(id, "decline"), timeoutMs);
      this.timer.set(id, timer);
      this.emit("required", { ...request, id });
    });
    app.on("disconnected", () => { for (const id of this.waiting.keys()) this.respond(id, "decline"); });
  }
  list() { return [...this.waiting.values()]; }
  respond(id: string, decision: Decision, extra?: Record<string, unknown>) {
    const request = this.waiting.get(id);
    if (!request) throw new Error("This approval is no longer pending");
    const timeout = this.timer.get(id);
    if (timeout) clearTimeout(timeout);
    this.timer.delete(id);
    this.waiting.delete(id);
    this.app.respondToApproval(request.id, request.method, decision, extra, request.params);
    this.emit("resolved", { id, decision });
  }
}
