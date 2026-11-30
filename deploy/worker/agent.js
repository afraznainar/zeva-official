/* ============================================================
   Zeva Mandi & Grills — the agent-facing layer.

   Three things live here so they can be exercised with `node` on this laptop
   (wrangler cannot run here, see AGENTS.md):
     - /index.md and Markdown for "/" when an agent sends Accept: text/markdown
     - the MCP Server Card at /.well-known/mcp/server-card.json (SEP-2127)
     - a small read-only MCP endpoint at /mcp (JSON-RPC over HTTP)
   Every fact comes from dist/llms.txt, so the site has one source of truth.
   ============================================================ */

const SITE = "https://www.zevamandiandgrills.in";
const HOME_PATHS = ["/", "/index.html"];
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

// SEP-2127: identity plus the remote endpoint. Cards deliberately do not list
// tools — those are read live from the server (tools/list).
export const MCP_CARD = {
  $schema: "static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  name: "in.zevamandiandgrills/restaurant",
  title: "Zeva Mandi & Grills",
  version: "1.1.0",
  description: "Menu, hours, location and ordering facts for Zeva Mandi & Grills, Mangaluru.",
  websiteUrl: SITE + "/",
  remotes: [
    {
      type: "streamable-http",
      url: SITE + "/mcp",
      supportedProtocolVersions: PROTOCOL_VERSIONS
    }
  ],
  _meta: {
    "in.zevamandiandgrills/capabilities": { tools: true, resources: false, prompts: false }
  }
};

const MCP_TOOLS = [
  {
    name: "get_site_facts",
    title: "Restaurant facts",
    description:
      "Official facts about Zeva Mandi & Grills: address, phone, hours, delivery, reservations, Zeva Gold and menu prices, read from the site's llms.txt.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true }
  },
  {
    name: "search_site_facts",
    title: "Search restaurant facts",
    description:
      "Search the official facts for a word or dish, e.g. 'mutton mandi', 'delivery' or 'Gold'. Returns the matching lines from llms.txt.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to look for in the restaurant facts" }
      },
      required: ["query"],
      additionalProperties: false
    },
    annotations: { readOnlyHint: true }
  }
];

const MCP_INSTRUCTIONS =
  "Read-only facts for Zeva Mandi & Grills, a mandi restaurant in Bolar, Mangaluru. " +
  "Booking and ordering are guest actions: point people to https://www.zevamandiandgrills.in/reserve " +
  "and https://www.zevamandiandgrills.in/menu, or the phone number 070227 71888.";

const MARKDOWN_LINK =
  '</index.md>; rel="alternate"; type="text/markdown"; title="Markdown version of this page", ' +
  '</llms.txt>; rel="alternate"; type="text/plain"; title="Machine-readable site facts"';

function headers(extra) {
  const out = new Headers(extra || {});
  out.set("x-content-type-options", "nosniff");
  return out;
}

function jsonResponse(status, payload, extra) {
  const h = headers(extra);
  h.set("content-type", "application/json; charset=utf-8");
  if (!h.has("cache-control")) h.set("cache-control", "no-store");
  return new Response(JSON.stringify(payload, null, 2), { status: status, headers: h });
}

function markdownResponse(text) {
  const h = headers({
    "content-type": "text/markdown; charset=utf-8",
    "vary": "accept",
    "cache-control": "public, max-age=3600"
  });
  return new Response(text, { status: 200, headers: h });
}

// Read one of the site's own text assets (/index.md, /llms.txt). Returns null
// rather than throwing, so a missing file degrades instead of breaking the page.
async function readText(env, url, pathname) {
  if (!env || !env.ASSETS) return null;
  try {
    const asset = await env.ASSETS.fetch(new URL(pathname, url.origin).toString());
    if (!asset || !asset.ok) return null;
    return await asset.text();
  } catch (error) {
    return null;
  }
}

function wantsMarkdown(request) {
  const accept = (request.headers.get("accept") || "").toLowerCase();
  return accept.indexOf("text/markdown") !== -1;
}

function withVary(current, value) {
  const have = String(current || "").split(",").map(function (part) { return part.trim(); })
    .filter(function (part) { return part && part !== "*"; });
  if (have.some(function (part) { return part.toLowerCase() === value.toLowerCase(); })) {
    return have.join(", ") || value;
  }
  have.push(value);
  return have.join(", ");
}

// The homepage HTML keeps its Link header (RFC 8288) and Vary on every response,
// because the same URL answers HTML or Markdown depending on Accept.
export function withHomeDiscovery(url, response) {
  if (!response || HOME_PATHS.indexOf(url.pathname) === -1) return response;
  const h = new Headers(response.headers);
  h.set("link", MARKDOWN_LINK);
  h.set("vary", withVary(h.get("vary"), "Accept"));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: h
  });
}

function rpcResult(id, result) {
  return jsonResponse(200, { jsonrpc: "2.0", id: id, result: result }, {
    "access-control-allow-origin": "*"
  });
}

function rpcError(id, code, message) {
  return jsonResponse(200, { jsonrpc: "2.0", id: id === undefined ? null : id, error: { code: code, message: message } }, {
    "access-control-allow-origin": "*"
  });
}

function textResult(text, isError) {
  const result = { content: [{ type: "text", text: text }] };
  if (isError) result.isError = true;
  return result;
}

async function callTool(name, args, env, url) {
  const facts = await readText(env, url, "/llms.txt");
  if (!facts) {
    return textResult(
      "The restaurant facts are not available right now. Call 070227 71888 (open daily 12 PM - 11 PM) for anything about the menu, delivery or bookings.",
      true
    );
  }
  if (name === "get_site_facts") return textResult(facts);
  if (name === "search_site_facts") {
    const query = String((args && args.query) || "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!query) return textResult("query is required", true);
    const terms = query.split(" ").slice(0, 8);
    const lines = facts
      .split("\n")
      .filter(function (line) {
        const low = line.toLowerCase();
        return terms.some(function (term) { return low.indexOf(term) !== -1; });
      })
      .slice(0, 40);
    return textResult(
      lines.length
        ? lines.join("\n")
        : "No line in llms.txt mentions " + query + ". See " + SITE + "/llms.txt for the full facts."
    );
  }
  return null;
}

async function mcp(request, env, url) {
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type, mcp-protocol-version, mcp-session-id, accept"
  };

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: headers(cors) });
  }
  if (request.method === "GET") {
    return jsonResponse(200, {
      name: "in.zevamandiandgrills/restaurant",
      title: "Zeva Mandi & Grills",
      protocolVersions: PROTOCOL_VERSIONS,
      tools: MCP_TOOLS.map(function (tool) { return { name: tool.name, description: tool.description }; })
    }, cors);
  }
  if (request.method !== "POST") {
    return jsonResponse(405, { error: "method not allowed" }, cors);
  }

  let message;
  try {
    message = await request.json();
  } catch (error) {
    return rpcError(null, -32700, "parse error");
  }
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return rpcError(null, -32600, "invalid request");
  }

  const id = message.id === undefined ? null : message.id;
  const method = String(message.method || "");
  const params = message.params && typeof message.params === "object" ? message.params : {};

  // Notifications (no id) are acknowledged with 202 and no body.
  if (method.indexOf("notifications/") === 0) {
    return new Response(null, { status: 202, headers: headers(cors) });
  }

  if (method === "initialize") {
    const asked = String(params.protocolVersion || "");
    return rpcResult(id, {
      protocolVersion: PROTOCOL_VERSIONS.indexOf(asked) !== -1 ? asked : PROTOCOL_VERSIONS[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "zeva-mandi-grills", title: "Zeva Mandi & Grills", version: MCP_CARD.version },
      instructions: MCP_INSTRUCTIONS
    });
  }
  if (method === "ping") return rpcResult(id, {});
  if (method === "tools/list") return rpcResult(id, { tools: MCP_TOOLS });
  if (method === "tools/call") {
    const name = String(params.name || "");
    const known = MCP_TOOLS.some(function (tool) { return tool.name === name; });
    if (!known) return rpcError(id, -32602, "unknown tool: " + (name || "(none)"));
    const result = await callTool(name, params.arguments, env, url);
    if (!result) return rpcError(id, -32603, "tool failed: " + name);
    return rpcResult(id, result);
  }
  if (method === "resources/list") return rpcResult(id, { resources: [] });
  if (method === "prompts/list") return rpcResult(id, { prompts: [] });

  return rpcError(id, -32601, "method not found: " + method);
}

export async function handleAgent(request, env, url) {
  if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
    return mcp(request, env, url);
  }

  if (request.method !== "GET" && request.method !== "HEAD") return null;

  if (url.pathname === "/.well-known/mcp/server-card.json") {
    const h = headers({
      "content-type": "application/mcp-server-card+json; charset=utf-8",
      "cache-control": "public, max-age=3600",
      "access-control-allow-origin": "*"
    });
    return new Response(JSON.stringify(MCP_CARD, null, 2), { status: 200, headers: h });
  }

  if (url.pathname === "/index.md") {
    const text = await readText(env, url, "/index.md");
    if (text) return markdownResponse(text);
    return null;
  }

  if (HOME_PATHS.indexOf(url.pathname) !== -1 && wantsMarkdown(request)) {
    const text = await readText(env, url, "/index.md");
    if (text) return markdownResponse(text);
  }

  return null;
}
