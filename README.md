<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/mem-island-dark.svg" />
    <img src="public/mem-island.svg" alt="Mem-Island" height="36" />
  </picture>
</h1>

Mem-Island keeps a project's memory: what an agent needs to know before it works on the project.
It is the same memory for every agent. Claude Code, Codex, Cursor, the DeepSeek Harness or any
client that speaks MCP read it from one place, so you can switch agents, or run several at once,
and none of them starts from nothing.

Around the memory is the project's board, and every agent works on it the same way: the memory's
documents, cards from Proposed to Done with a checklist of what done means, the project's
decisions (ADRs, which agents propose and only you accept), code reviews that each model makes on
its own, files and skills, and a vault encrypted in your browser.

This repository is Mem-Island's open-source core. The hosted service is at
[mem-island.com](https://mem-island.com).

## What is here

```text
core/            the board's rules, shared by the app, the page and the hooks
cloud/           the app: the API, the MCP server (cloud/mcp.mjs), sign-in (Better Auth), the jobs
cloud/migrations the schema, one numbered sequence; bin/migrate.mjs applies it
web/             the page: React and Mantine, built by Vite into dist/site
public/          the sign-in pages for agents (login.html, consent.html) and the icons
hooks/           hooks for agents' harnesses: they make a session read the memory before it changes a file
bin/             the command line: migrations, an import, VAPID keys, the vault's upload
test/            the tests: npm test
plugins/         the Claude Code plugin mem-island, with its marketplace in .claude-plugin/
```

Not here, because they run the hosted service: its billing and plans, its operator's console,
the features that ask a hosted model of ours (Related, the links between review findings, the
memory's assistant), and how it is deployed. The core runs without them. Without the billing, no
plan limits a workspace.

The migrations go out whole, those of the parts not here too, so the numbered sequence stays
one. Their tables stay empty.

## Using it with your agents

On the hosted service, a project's **Connect an agent** gives each agent's lines. In Claude Code
the plugin brings the MCP server and the hooks:

```text
/plugin marketplace add Aroundweb-LLC/mem-island
/plugin install mem-island@mem-island
```

The plugin connects to the hosted service (`https://mcp.mem-island.com/mcp`).

## Running it yourself

**Self-hosting is not supported.** The core runs on its own, but nobody here helps run it, and a
release may change what follows without notice. If you run a changed version for others over a
network, the AGPL asks you to offer them its source (section 13).

### What it needs

- Node 22 or later (the service runs 24).
- Postgres 16 or later with [pgvector](https://github.com/pgvector/pgvector) (the service runs 18).
- A reverse proxy with TLS in front of the app.

### The database

As a superuser, make a role that owns the board's database and may make roles (the migrations
make the app's own, `mem_island_app` and `mem_island_operator`, and row-level security is the
access control), its database, and the extension:

```sql
create role memisland login createrole password '<a password>';
alter role memisland set createrole_self_grant = 'set, inherit';
create database mem_island owner memisland;
\c mem_island
create extension vector;
```

### The environment

A file the app reads, which only its user can read:

```bash
DATABASE_URL=postgresql://memisland:<password>@localhost/mem_island
APP_ORIGIN=https://board.example.com      # where the page is, as the browser sees it
AUTH_SECRET=<openssl rand -base64 32>     # sign-in's own secret, 32 characters or more
ADMIN_EMAIL=you@example.com               # whose account is the admin, at its first sign-in
CRON_SECRET=<openssl rand -hex 32>        # guards the jobs' paths and your mail endpoint
# TENANT_SLUG=main  TENANT_NAME=Mem-Island   the first workspace
# TIME_ZONE=Europe/Athens                    the day of a card made by an agent
# MCP_ORIGIN=https://mcp.example.com         MCP at an address of its own; APP_ORIGIN unless set
```

`cloud/function.mjs` lists every name it reads, with what each one does.

### Build and run

```bash
npm ci
npm run build                                   # the page, into dist/site
node --env-file=<file> bin/migrate.mjs          # the schema, up to date
node --env-file=<file> cloud/dev.mjs            # http://127.0.0.1:4848 (MEM_ISLAND_DEV_PORT)
```

`cloud/dev.mjs` serves the page, the API, MCP and sign-in in one process, on this machine alone.
Put the reverse proxy in front of it, at `APP_ORIGIN`. Agents reach MCP at `<APP_ORIGIN>/mcp`
(or `<MCP_ORIGIN>/mcp`), and sign in through the board's own OAuth. The hosted service runs
`cloud/server.mjs` instead: the same app without the page, which something else serves with its
headers (those of `public/_headers`, and the policy of its own that `/diagram` has in
`cloud/dev.mjs`).

### Signing in

Sign up on the page with `ADMIN_EMAIL`, and verify the address with the code it is sent. Without
email (below), the code is in the database:

```sql
select identifier, value from neon_auth.verification order by "createdAt" desc limit 5;
```

The code is the digits at the start of `value`. (The schema keeps the name `neon_auth` from where
the service ran first.) Then invite people from Account → Workspace: they sign up with the address
invited. An account that signs up uninvited waits, since letting one in is the operator's console,
which is not here. To let anyone in, each with a workspace of their own, open sign-up as the
database's owner: `update app.service set signup = 'open';`.

### Email

The app hands each email to an endpoint of yours, which sends it. With `MAIL_FROM` (the address
emails come from) and `MAIL_URL` set, it posts each email there as JSON,
`{ "from", "to", "subject", "text", "html" }` (`html` optional), with the header
`Authorization: Bearer <CRON_SECRET>`, and takes `{ "ok": true }` as sent. Without them no email
goes: each is logged as skipped, and notifications by email are off.

### The jobs

Nothing runs them for you. Call them with `POST` from a timer of your own (cron, systemd):

- every few minutes, `/internal/notify/<CRON_SECRET>`, which sends what is new to each person who
  turned notifications on: by web push, and by email through your endpoint;
- where the search by meaning is on, `/internal/assist/<CRON_SECRET>`, which embeds what changed;
- once a day, `/internal/backup/<CRON_SECRET>`, which prunes what the live updates, MCP's calls and
  the email log keep.

```bash
curl -fsS -X POST "http://127.0.0.1:4848/internal/notify/$CRON_SECRET"
```

### Optional

- **Web push**: `node bin/vapid-keys.mjs <file>` once, then `VAPID_PUBLIC_KEY` and
  `VAPID_PRIVATE_KEY` from that file. Keep it: a new pair makes every device turn them on again.
- **GitHub**: sign-in with GitHub and linking repositories through a GitHub App of yours
  (`GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`,
  `GITHUB_APP_PRIVATE_KEY` in base64, `GITHUB_APP_WEBHOOK_SECRET`; its callback is
  `<APP_ORIGIN>/auth/callback/github`). Without them, a project links a repository by a webhook
  of its own.
- **The search by meaning**: `EMBED_URL`, `EMBED_KEY` and `EMBED_MODEL`, a provider of OpenAI's
  embeddings API with Qwen3-Embedding-0.6B (1024 numbers). Without them the search is by words.
- **Summaries into the memory**: `SUMMARY_API_KEY`, with `SUMMARY_URL` and `SUMMARY_MODEL` for an
  API in OpenAI's chat-completions shape. Without the key, the page offers no Summarize.

### Backups and updates

Back up the database yourself (`pg_dump`, or archiving of your own). A project's owners can also
download it as one `.zip`, which `bin/import.mjs` and the page's New project → From an export read
back.

To update: the new release's files, then `npm ci`, `npm run build`, `bin/migrate.mjs`, and the app
started again. A migration that ran is never changed: each release adds new ones.

## Development

```bash
npm test                                             # the tests that need no database
TEST_DATABASE_URL=<a database of its own> npm test   # and those that do
```

The tests that need Postgres wipe the data of the database they are given and make the app's
roles in its cluster: give them one of their own, never one that holds a board. In Docker:

```bash
docker run --rm -d --name mem-island-test -e POSTGRES_PASSWORD=test -p 127.0.0.1:5433:5432 pgvector/pgvector:pg18
TEST_DATABASE_URL=postgresql://postgres:test@localhost:5433/postgres npm test
docker stop mem-island-test
```

## Contributing

Issues are welcome; pull requests are not taken. [CONTRIBUTING.md](CONTRIBUTING.md) says why.

## License

Copyright © 2026 Aroundweb LLC.

Mem-Island's core is free software under the GNU Affero General Public License, version 3 only
([LICENSE](LICENSE)).
