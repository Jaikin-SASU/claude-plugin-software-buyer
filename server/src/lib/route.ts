import { GITHUB_REPO } from "./types.js";

export const HOME = `prix-logiciel — read-only French software price MCP
Repo: ${GITHUB_REPO}
Privacy: ${GITHUB_REPO}/blob/main/PRIVACY.md
MCP endpoint: /mcp
`;

const MCP_URL = "https://mcp.jaikin.eu/mcp";
const PRIVACY_URL = `${GITHUB_REPO}/blob/main/PRIVACY.md`;

const LANDING_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>prix-logiciel — MCP server</title>
</head>
<body>
<main>
<h1>prix-logiciel — MCP server</h1>
<section lang="en">
<p>This is a read-only MCP server for French software price data; use it from an MCP client such as Claude.</p>
<p>Configure the MCP address as <code>${MCP_URL}</code>.</p>
<p>It stores no conversation data.</p>
</section>
<section lang="fr">
<p>Ceci est un serveur MCP en lecture seule pour les prix logiciels en France ; il s'utilise depuis un client MCP comme Claude.</p>
<p>L'adresse à configurer est <code>${MCP_URL}</code>.</p>
<p>Il ne stocke aucune donnée de conversation.</p>
</section>
<p><a href="${GITHUB_REPO}">GitHub repository</a> · <a href="${PRIVACY_URL}">PRIVACY.md</a></p>
</main>
</body>
</html>
`;

export type RouteDecision =
  | { kind: "static"; response: Response }
  | { kind: "mcp" };

function acceptsEventStream(accept: string | null): boolean {
  return (accept ?? "").toLowerCase().includes("text/event-stream");
}

export const MAX_BODY_BYTES = 32 * 1024;

const SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["strict-transport-security", "max-age=63072000; includeSubDomains"],
  ["x-content-type-options", "nosniff"],
  ["x-frame-options", "DENY"],
  ["referrer-policy", "no-referrer"],
  ["permissions-policy", "camera=(), microphone=(), geolocation=()"],
  [
    "content-security-policy",
    "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  ],
];

export function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of SECURITY_HEADERS) {
    if (!headers.has(key)) headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function payloadTooLarge(): Response {
  return withSecurityHeaders(
    new Response("Payload Too Large", {
      status: 413,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      },
    }),
  );
}

export async function enforceBodyLimit(
  request: Request,
  maxBytes = MAX_BODY_BYTES,
): Promise<{ ok: true; request: Request } | { ok: false; response: Response }> {
  const rawLength = request.headers.get("content-length");
  if (rawLength !== null) {
    const parsed = Number(rawLength);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > maxBytes) {
      return { ok: false, response: payloadTooLarge() };
    }
  }

  if (
    request.method === "GET" ||
    request.method === "HEAD" ||
    request.method === "OPTIONS" ||
    !request.body
  ) {
    return { ok: true, request };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return { ok: false, response: payloadTooLarge() };
    }
    chunks.push(value);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return {
    ok: true,
    request: new Request(request.url, {
      method: request.method,
      headers: request.headers,
      body,
    }),
  };
}

function landingResponse(): Response {
  return withSecurityHeaders(
    new Response(LANDING_HTML, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        // Same URL serves MCP clients: never let a shared cache store the HTML.
        "cache-control": "no-store",
        vary: "Accept",
      },
    }),
  );
}

function homeResponse(): Response {
  return withSecurityHeaders(
    new Response(HOME, {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8" },
    }),
  );
}

/**
 * Decide whether to serve a static response or delegate to the MCP handler.
 * Browser GET /mcp (Accept without text/event-stream) gets an HTML landing page.
 */
export function decideRoute(request: Request): RouteDecision {
  const url = new URL(request.url);

  if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/") {
    return { kind: "static", response: homeResponse() };
  }

  if (
    (request.method === "GET" || request.method === "HEAD") &&
    url.pathname === "/mcp" &&
    !acceptsEventStream(request.headers.get("accept"))
  ) {
    return { kind: "static", response: landingResponse() };
  }

  return { kind: "mcp" };
}
