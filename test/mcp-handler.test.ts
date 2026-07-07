import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ArtifactStore } from "../src/store/index.js";
import { handleMcpRequest } from "../src/mcp/index.js";

let dir: string;
let store: ArtifactStore;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "artifact-hub-mcp-"));
  store = new ArtifactStore({ rootDir: dir });
  await store.init();
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("GET /mcp", () => {
  it("returns 405 instead of opening a standalone SSE stream", async () => {
    const res = await handleMcpRequest(
      new Request("http://test/mcp", {
        method: "GET",
        headers: { accept: "text/event-stream" },
      }),
      store,
      "http://test",
      "test",
    );
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST, DELETE");
    const body = await res.json();
    expect(body.error.code).toBe(-32000);
  });
});
