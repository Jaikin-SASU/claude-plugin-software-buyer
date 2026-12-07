import { describe, expect, it } from "vitest";
import { GITHUB_REPO } from "../src/lib/types.js";
import {
  decideRoute,
  enforceBodyLimit,
  MAX_BODY_BYTES,
} from "../src/lib/route.js";

describe("decideRoute", () => {
  it("GET /mcp with Accept text/html returns 200 HTML landing page", async () => {
    const request = new Request("https://mcp.jaikin.eu/mcp", {
      method: "GET",
      headers: { Accept: "text/html,application/xhtml+xml" },
    });
    const decision = decideRoute(request);

    expect(decision.kind).toBe("static");
    if (decision.kind !== "static") return;

    expect(decision.response.status).toBe(200);
    expect(decision.response.headers.get("content-type")).toBe(
      "text/html; charset=utf-8",
    );
    expect(decision.response.headers.get("x-content-type-options")).toBe(
      "nosniff",
    );
    // Same URL serves MCP clients: never let a shared cache store the HTML.
    expect(decision.response.headers.get("cache-control")).toBe("no-store");
    expect(decision.response.headers.get("vary")).toBe("Accept");

    const html = await decision.response.text();
    expect(html).toContain("<title>prix-logiciel — MCP server</title>");
    expect(html).not.toMatch(/<script[\s>]/i);
    expect(html).toContain("https://mcp.jaikin.eu/mcp");
    expect(html).toContain(GITHUB_REPO);
    expect(html).toContain(`${GITHUB_REPO}/blob/main/PRIVACY.md`);
    expect(html).toMatch(/read-only/i);
    expect(html).toMatch(/Claude/);
    expect(html).toMatch(/conversation/i);
    expect(html).toMatch(/lecture seule/i);
  });

  it("GET /mcp with Accept text/event-stream delegates to MCP handler", () => {
    const request = new Request("https://mcp.jaikin.eu/mcp", {
      method: "GET",
      headers: { Accept: "text/event-stream" },
    });
    expect(decideRoute(request)).toEqual({ kind: "mcp" });
  });

  it("POST /mcp delegates to MCP handler", () => {
    const request = new Request("https://mcp.jaikin.eu/mcp", {
      method: "POST",
      headers: { Accept: "application/json, text/event-stream" },
    });
    expect(decideRoute(request)).toEqual({ kind: "mcp" });
  });

  it("GET / returns plain-text home", async () => {
    const request = new Request("https://mcp.jaikin.eu/", { method: "GET" });
    const decision = decideRoute(request);

    expect(decision.kind).toBe("static");
    if (decision.kind !== "static") return;

    expect(decision.response.status).toBe(200);
    expect(decision.response.headers.get("content-type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(decision.response.headers.get("strict-transport-security")).toBe(
      "max-age=63072000; includeSubDomains",
    );
    expect(decision.response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(decision.response.headers.get("x-frame-options")).toBe("DENY");
    expect(decision.response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(decision.response.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    const body = await decision.response.text();
    expect(body).toContain("prix-logiciel — read-only French software price MCP");
    expect(body).toContain("MCP endpoint: /mcp");
  });

  it("rejects oversized requests via Content-Length and chunked stream (413)", async () => {
    const byHeader = new Request("https://mcp.jaikin.eu/mcp", {
      method: "POST",
      headers: { "content-length": String(MAX_BODY_BYTES + 1) },
      body: "{}",
    });
    const r1 = await enforceBodyLimit(byHeader);
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.response.status).toBe(413);
      expect(r1.response.headers.get("strict-transport-security")).toContain("63072000");
    }

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_BODY_BYTES + 10));
        controller.close();
      },
    });
    const byStream = new Request("https://mcp.jaikin.eu/mcp", {
      method: "POST",
      body: stream,
      // @ts-expect-error Node undici duplex stream option
      duplex: "half",
    });
    const r2 = await enforceBodyLimit(byStream);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.response.status).toBe(413);
  });
});
