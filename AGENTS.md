# artifact-hub Agent Guidance

## Commands

- Typecheck: `npm run typecheck`
- Test: `npm test` (vitest, `test/**/*.test.ts`, node environment — no network or Cloudflare credentials required)
- Build: `npm run build` (embeds CSS, then vite build)
- Local dev server: `npm run dev` (wrangler dev)
- Done when: `npm run typecheck && npm test && npm run build` all pass.

## Rules not inferable from the repo

- Deployment happens automatically on push to `main` via GitHub Actions (`.github/workflows/deploy.yml`). Do not run `npm run deploy` manually unless explicitly asked.
- Production is <https://artifact-hub.ijiwarunahello.workers.dev>, protected by Cloudflare Access. Client credentials live in `~/.zshenv` and are maintained by `./scripts/install-client.sh`. Never commit or echo credentials.
- `clients/` ships the agent plugin (skills + MCP config) shared by Claude Code and Codex. Changes there only reach installed plugins after the user updates the plugin marketplace.
