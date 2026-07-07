---
name: wrangler-maintenance
description: Use when tailing logs, inspecting KV/R2 remote state, diagnosing a production incident on the deployed Worker, or explaining why `npm run deploy` should not be run manually. Also triggers on 5xx spikes, "is the worker down", KV quota/read-limit errors, or requests to check wrangler.toml bindings.
---

# Wrangler Maintenance & Troubleshooting

Artifact Hub runs on Cloudflare Workers Free tier at `https://artifact-hub.ijiwarunahello.workers.dev`. Deploys are CI-driven, not manual.

## When to trigger

- User reports errors, downtime, or unexpected behavior on the deployed Worker
- Questions about KV or R2 quota, capacity, or limits
- Requests to check `wrangler.toml` bindings
- Requests to deploy manually — explain the CI-only rule instead

## Local development

`npm run dev` runs `wrangler dev`, which by default simulates KV/R2 locally — separate from production data.

- `wrangler dev --local` / `-l` (default): local-only simulated storage, safe to experiment with
- `wrangler dev --remote` / `-r`: binds to the real production KV/R2 and consumes real quota — use sparingly, only when you specifically need to test against live data

## Deployment is CI-only

Push to `main` triggers `.github/workflows/deploy.yml`: checkout → Node 22 → `npm ci` → `npm run build` → `npm test` → `npx wrangler deploy`, authenticated via the `CLOUDFLARE_API_TOKEN` secret. No account/zone ID is hardcoded anywhere.

Do not run `npm run deploy` or `npx wrangler deploy` locally unless the user explicitly asks — merging to `main` is the deploy action.

## Reading the bindings (wrangler.toml)

| Binding | Type | Purpose |
|---------|------|---------|
| `ARTIFACT_KV` | KV namespace | Artifact metadata store |
| `ARTIFACT_R2` | R2 bucket (`artifact-hub`) | Artifact content blobs |
| `PUBLIC_BASE_URL` | var | Public base URL for generated links |

`wrangler.toml` is the source of truth — read it directly rather than assuming these values are still current.

## Tailing logs

- `npx wrangler tail` — human-readable, live stream of requests and exceptions
- `npx wrangler tail --format json` — machine-parseable, useful for grep/jq or for confirming a fix post-deploy
- Useful filters: `--status error`, `--method <verb>`, `--search <term>`, `--ip self`

## Inspecting KV (remote)

- `npx wrangler kv key list --remote --binding=ARTIFACT_KV [--prefix <prefix>]`
- `npx wrangler kv key get --remote --binding=ARTIFACT_KV "<key>" --text`
- `put`/`delete` are destructive — only use them for one-off migrations (see `scripts/migrate-data.ts` for the existing pattern), and confirm with the user first

## Inspecting R2 (remote)

- `npx wrangler r2 object get --remote "artifact-hub/<key>" --file=<path>`
- `npx wrangler r2 object put --remote ...` — same caution as KV writes above

For bucket capacity/usage monitoring and archival policy, use the `storage-monitoring` skill instead — this section is for ad hoc object inspection during an incident, not capacity management.

## Diagnosing an outage — general workflow

1. Confirm scope — hit `/api/health` and one or two other routes; is it all routes or one?
2. Run `npx wrangler tail` immediately, live, while the symptom is reproduced or ongoing — look for uncaught exceptions, not just status codes.
3. If tail alone doesn't explain frequency or timing, ask the user to pull Cloudflare dashboard Analytics (GraphQL hourly request counts) — the agent has no API/MCP access to this, so this step needs human help.
4. Correlate against recent deploys with `git log --oneline -10 main`.
5. If quota or capacity is suspected, check KV/R2 state using the sections above.
6. Form a hypothesis, propose the minimal fix, and get it merged to `main` (CI deploys automatically).
7. Verify with `npx wrangler tail --format json` post-merge to confirm the error class is gone.

## Worked example: KV daily-quota exhaustion (issue #12 / PR #13)

- **Symptom**: all requests, including `/api/health`, returned HTTP 500 (edge error 1101).
- **Step 1**: `wrangler tail` immediately surfaced `Error: KV get() limit exceeded for the day` at `CloudflareStore.init` — the Workers KV free-tier cap (100k reads/day, resets 00:00 UTC) had been hit.
- **Step 2 (root cause)**: correlating Cloudflare Analytics hourly request counts with client logs showed `/mcp` invocations were mostly uncaught exceptions — an MCP client with no backoff was retrying in a loop, and each retry called `store.init()`, hammering KV.
- **Fix** (PR #13 / `e3d6888`): lazy `store.init()` moved out of `worker.ts` into request-time middleware and each MCP tool handler (idempotent, guarded); `/api/health` no longer touches KV; `handleMcpRequest` wraps the transport call in try/catch, returning a proper 4xx JSON-RPC error instead of throwing; frontend polling relaxed from 3s to 15s with exponential backoff and a `document.hidden` pause.
- **Verification**: `npx wrangler tail --format json` post-fix confirmed no more uncaught `/mcp` exceptions.
- **Takeaway**: a thrown exception on a hot path can become a quota-exhaustion incident when a retrying client has no backoff — check for retry loops, not just the immediate error.

## Related skills

- `storage-monitoring` — R2 capacity, usage thresholds, and archival workflow
