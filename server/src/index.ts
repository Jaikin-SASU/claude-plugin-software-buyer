import { createMcpHandler } from "agents/mcp";
import datasetJson from "./data/dataset.json";
import type { Dataset } from "./lib/types.js";
import {
  decideRoute,
  enforceBodyLimit,
  withSecurityHeaders,
} from "./lib/route.js";
import { buildServer } from "./server.js";

const dataset = datasetJson as Dataset;

export default {
  async fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response> {
    const decision = decideRoute(request);
    if (decision.kind === "static") {
      return decision.response;
    }

    const checked = await enforceBodyLimit(request);
    if (!checked.ok) {
      return checked.response;
    }

    // Fresh server per request (stateless). createMcpHandler exists on agents/mcp
    // and routes SDK v1 servers through the WorkerTransport lane.
    const response = await createMcpHandler(buildServer(dataset), { route: "/mcp" })(
      checked.request,
      env,
      ctx,
    );
    return withSecurityHeaders(response);
  },
} satisfies ExportedHandler;
