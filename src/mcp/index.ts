import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { IArtifactStore } from "../store/interface.js";
import { ARTIFACT_KINDS, CREATABLE_ARTIFACT_KINDS } from "../types/artifact.js";
import { extractTextSummary } from "../http/summary.js";

const MAX_CONTENT_BYTES = 2 * 1024 * 1024;

function assertSize(content: string): void {
  const size = new TextEncoder().encode(content).byteLength;
  if (size > MAX_CONTENT_BYTES) {
    throw new Error(
      `content too large: ${size} bytes (max ${MAX_CONTENT_BYTES})`,
    );
  }
}

export function registerTools(
  server: McpServer,
  store: IArtifactStore,
  publicBaseUrl: string,
): void {
  const urlFor = (id: string) => `${publicBaseUrl}/a/${id}`;

  server.registerTool(
    "artifact_create",
    {
      title: "Create artifact",
      description:
        "Upload a new artifact. kind must be one of: html (preferred for write-ups — supports layout, diagrams, interactivity), svg, mermaid, or code. Markdown is not accepted — use html instead so diagrams and structure ship with the prose. Same id overwrites and returns overwritten=true.",
      inputSchema: {
        kind: z.enum(CREATABLE_ARTIFACT_KINDS),
        title: z.string().min(1).max(200),
        content: z.string(),
        id: z.string().min(1).max(120).optional(),
        tags: z.array(z.string()).optional(),
        summary: z.string().max(500).optional(),
        language: z.string().max(40).optional(),
        source: z
          .object({
            agent: z.string().optional(),
            session: z.string().optional(),
            project: z.string().optional(),
            repo: z.string().optional(),
          })
          .optional(),
        related: z.array(z.string()).optional(),
      },
    },
    async (args) => {
      await store.init();
      assertSize(args.content);
      const stats = await store.storageStats();
      const contentBytes = new TextEncoder().encode(args.content).byteLength;
      const HARD_LIMIT = 9.5 * 1024 * 1024 * 1024;
      if (stats.totalBytes + contentBytes > HARD_LIMIT) {
        throw new Error(
          `R2 storage limit: ${(stats.totalBytes / 1024 ** 3).toFixed(2)} GB / 10 GB used. Archive old artifacts first.`,
        );
      }
      const { meta, overwritten } = await store.create(args);
      const url = urlFor(meta.id);
      return {
        content: [
          {
            type: "text" as const,
            text: `${overwritten ? "Overwrote" : "Created"} ${meta.id}\n${url}`,
          },
        ],
        structuredContent: { id: meta.id, url, overwritten },
      };
    },
  );

  server.registerTool(
    "artifact_update",
    {
      title: "Update artifact",
      description: "Patch fields and/or content of an existing artifact by id.",
      inputSchema: {
        id: z.string().min(1),
        content: z.string().optional(),
        title: z.string().min(1).max(200).optional(),
        tags: z.array(z.string()).optional(),
        summary: z.string().max(500).optional(),
        language: z.string().max(40).optional(),
        related: z.array(z.string()).optional(),
      },
    },
    async (args) => {
      await store.init();
      if (args.content !== undefined) assertSize(args.content);
      const meta = await store.update(args);
      const url = urlFor(meta.id);
      return {
        content: [{ type: "text" as const, text: `Updated ${meta.id}\n${url}` }],
        structuredContent: { id: meta.id, url },
      };
    },
  );

  server.registerTool(
    "artifact_list",
    {
      title: "List artifacts",
      description: "List artifact metadata, newest first. Use filters to narrow.",
      inputSchema: {
        kind: z.enum(ARTIFACT_KINDS).optional(),
        tag: z.string().optional(),
        agent: z.string().optional(),
        limit: z.number().int().min(1).max(200).optional(),
        since: z.string().optional(),
      },
    },
    async (args) => {
      await store.init();
      const items = store.list(args);
      const text =
        items.length === 0
          ? "(no artifacts)"
          : items.map((m) => `- ${m.id} [${m.kind}] ${m.title}`).join("\n");
      return {
        content: [{ type: "text" as const, text }],
        structuredContent: { items },
      };
    },
  );

  server.registerTool(
    "artifact_get",
    {
      title: "Get artifact",
      description:
        "Fetch the full content and metadata for an artifact by id. Use this to inject prior research into your context. Set summary_only=true to get metadata and a text summary without the full content (saves context window).",
      inputSchema: {
        id: z.string().min(1),
        summary_only: z.boolean().optional(),
      },
    },
    async ({ id, summary_only }) => {
      await store.init();
      const artifact = await store.get(id);
      if (!artifact) {
        return {
          content: [{ type: "text" as const, text: `not found: ${id}` }],
          isError: true,
        };
      }
      if (summary_only) {
        const textSummary = artifact.summary
          ?? extractTextSummary(artifact.content, artifact.kind);
        const { content: _, ...meta } = artifact;
        return {
          content: [{ type: "text" as const, text: textSummary }],
          structuredContent: { ...meta, textSummary },
        };
      }
      return {
        content: [{ type: "text" as const, text: artifact.content }],
        structuredContent: { ...artifact },
      };
    },
  );

  server.registerTool(
    "artifact_search",
    {
      title: "Search artifacts",
      description:
        "Full-text search across title, summary, tags, and body. Returns ranked hits with snippets.",
      inputSchema: {
        query: z.string().min(1),
        kind: z.enum(ARTIFACT_KINDS).optional(),
        tag: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      },
    },
    async (args) => {
      await store.init();
      const hits = await store.search(args.query, args);
      const text =
        hits.length === 0
          ? "(no hits)"
          : hits
              .map(
                (h) =>
                  `- ${h.meta.id} [${h.meta.kind}] ${h.meta.title}\n  ${h.snippet}`,
              )
              .join("\n");
      return {
        content: [{ type: "text" as const, text }],
        structuredContent: { hits },
      };
    },
  );

  server.registerTool(
    "storage_stats",
    {
      title: "Storage statistics",
      description:
        "Get R2 storage usage. Returns total bytes, object count, per-artifact sizes, and usage percentage against the 10 GB free tier.",
      inputSchema: {},
    },
    async () => {
      await store.init();
      const stats = await store.storageStats();
      const FREE_TIER = 10 * 1024 * 1024 * 1024;
      const pct = ((stats.totalBytes / FREE_TIER) * 100).toFixed(1);
      const totalMB = (stats.totalBytes / (1024 * 1024)).toFixed(1);
      const top = stats.artifacts.slice(0, 10);
      const lines = [
        `Storage: ${totalMB} MB / 10,240 MB (${pct}%)`,
        `Objects: ${stats.objectCount}`,
        "",
        "Top artifacts by size:",
        ...top.map(
          (a) =>
            `  ${(a.bytes / 1024).toFixed(1)} KB  ${a.id}`,
        ),
      ];
      if (parseFloat(pct) >= 80) {
        lines.unshift(`WARNING: Storage usage at ${pct}% — consider archiving old artifacts.`);
      }
      return {
        content: [{ type: "text" as const, text: lines.join("\n") }],
        structuredContent: { ...stats, usagePercent: parseFloat(pct), freeTierBytes: FREE_TIER },
      };
    },
  );

  server.registerTool(
    "artifact_delete",
    {
      title: "Delete artifact",
      description:
        "Permanently delete an artifact by id. Removes content, metadata, and index entry. Cannot be undone — archive locally first if needed.",
      inputSchema: {
        id: z.string().min(1),
      },
    },
    async ({ id }) => {
      await store.init();
      if (!store.has(id)) {
        return {
          content: [{ type: "text" as const, text: `not found: ${id}` }],
          isError: true,
        };
      }
      await store.delete(id);
      return {
        content: [{ type: "text" as const, text: `Deleted ${id}` }],
        structuredContent: { id, deleted: true },
      };
    },
  );
}

function buildServer(
  store: IArtifactStore,
  opts: { publicBaseUrl: string; version: string },
): McpServer {
  const server = new McpServer({
    name: "artifact-hub",
    version: opts.version,
  });
  registerTools(server, store, opts.publicBaseUrl);
  return server;
}

// --- Node.js transport (used by src/server.ts for local dev) ---

export interface McpHandle {
  handle: (req: IncomingMessage, res: ServerResponse, body?: unknown) => Promise<void>;
  close: () => Promise<void>;
}

export async function createMcp(
  store: IArtifactStore,
  opts: { publicBaseUrl: string; version: string },
): Promise<McpHandle> {
  const transports = new Map<string, StreamableHTTPServerTransport>();

  const handle = async (
    req: IncomingMessage,
    res: ServerResponse,
    body?: unknown,
  ): Promise<void> => {
    const sessionHeader = req.headers["mcp-session-id"];
    const sessionId = Array.isArray(sessionHeader) ? sessionHeader[0] : sessionHeader;

    let transport = sessionId ? transports.get(sessionId) : undefined;

    if (!transport) {
      if (req.method !== "POST" || !isInitializeRequest(body)) {
        res.statusCode = 400;
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            error: {
              code: -32000,
              message:
                "Bad Request: no valid session. Send an initialize request first.",
            },
            id: null,
          }),
        );
        return;
      }
      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (id) => {
          transports.set(id, transport!);
        },
      });
      transport.onclose = () => {
        if (transport!.sessionId) transports.delete(transport!.sessionId);
      };
      const server = buildServer(store, opts);
      await server.connect(transport);
    }

    await transport.handleRequest(req, res, body);
  };

  const close = async (): Promise<void> => {
    for (const t of transports.values()) {
      await t.close();
    }
    transports.clear();
  };

  return { handle, close };
}

// --- Web Standard transport (used by src/worker.ts for Cloudflare Workers) ---

export async function handleMcpRequest(
  request: Request,
  store: IArtifactStore,
  publicBaseUrl: string,
  version: string,
): Promise<Response> {
  if (request.method === "GET") {
    // Each request gets a fresh, disposable transport (stateless mode), so a GET's
    // standalone SSE stream would never receive a server-initiated message and would
    // hang until the Workers runtime force-cancels it. This server has no async
    // notifications to push, so refuse the stream up front instead of hanging.
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed: this server does not support the standalone SSE stream." },
        id: null,
      }),
      {
        status: 405,
        headers: { Allow: "POST, DELETE", "content-type": "application/json" },
      },
    );
  }
  try {
    const transport = new WebStandardStreamableHTTPServerTransport();
    const server = buildServer(store, { publicBaseUrl, version });
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (err) {
    const message = err instanceof Error ? err.message : "internal error";
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32000, message },
        id: null,
      }),
      {
        status: 400,
        headers: { "content-type": "application/json" },
      },
    );
  }
}
