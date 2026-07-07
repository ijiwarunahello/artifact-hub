# artifact-hub Agent Guidance

## Commands

- Typecheck: `npm run typecheck`
- Test: `npm test` (vitest, `test/**/*.test.ts`, node environment — no network or Cloudflare credentials required)
- Build: `npm run build` (embeds CSS, then vite build)
- Local dev server: `npm run dev` (wrangler dev)
- Done when: `npm run typecheck && npm test && npm run build` all pass.

## Rules not inferable from the repo

- Deployment happens automatically on push to `main` via GitHub Actions (`.github/workflows/deploy.yml`). Do not run `npm run deploy` manually unless explicitly asked.
- For local dev with real bindings, log tailing, KV/R2 inspection, or diagnosing a production incident, see the `wrangler-maintenance` skill (`clients/agent-plugin/skills/wrangler-maintenance/SKILL.md`) — it also walks through issue #12's KV-quota-exhaustion incident as a worked diagnostic example.
- Production is <https://artifact-hub.ijiwarunahello.workers.dev>, protected by Cloudflare Access. Client credentials live in `~/.zshenv` and are maintained by `./scripts/install-client.sh`. Never commit or echo credentials.
- `clients/` ships the agent plugin (skills + MCP config) shared by Claude Code and Codex. Changes there only reach installed plugins after the user updates the plugin marketplace.
  - By default the marketplace tracks the GitHub remote (`known_marketplaces.json` source `github`), so it only ever reflects commits already pushed to `main` — editing a skill locally does nothing until it's committed and pushed, then the marketplace is updated (`claude plugin marketplace update artifact-hub`).
  - For local iteration on skills/commands before committing, re-register the marketplace against this working directory instead: `claude plugin marketplace remove artifact-hub` then `claude plugin marketplace add /absolute/path/to/artifact-hub`, then `claude plugin install artifact-hub@artifact-hub` (removing the marketplace also uninstalls the plugin, so reinstall is required). With a `directory` source, `claude plugin marketplace update artifact-hub` (or reinstall) picks up uncommitted working-tree changes immediately — no push needed. Switch back to the GitHub source before relying on other machines/collaborators seeing the same plugin state.
