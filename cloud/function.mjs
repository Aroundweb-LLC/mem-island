// The app from its environment: the API, MCP and the jobs, as cloud/server.mjs runs them on the VPS
// (and cloud/dev.mjs on a developer's machine). The file keeps its name from the days it was the
// Neon Function's entry (ADR-5 moved the board off Neon).
//   DATABASE_URL          Postgres, as the database's owner (on the VPS, through its socket)
//   AUTH_SECRET           sign-in inside the app (cloud/auth-server.mjs): without it nobody signs in
//   APP_ORIGIN            the page's origin, e.g. https://app.mem-island.example.com
//   MCP_ORIGIN            the MCP server's origin, when it has one of its own (the Worker's
//                         MCP_HOST), e.g. https://mcp.mem-island.example.com: its resource is
//                         <MCP_ORIGIN>/mcp. Else APP_ORIGIN
//   ADMIN_EMAIL           the address whose verified account is the admin, at its first sign-in
//   TENANT_SLUG, TENANT_NAME   the first tenant, made for the admin (main, Mem-Island)
//   TIME_ZONE             the day of a card made by an agent or the command line (Europe/Athens)
//   CRON_SECRET           guards /internal/backup/<CRON_SECRET> (the daily cleanup),
//                         and /internal/notify/<CRON_SECRET> and /internal/assist/<CRON_SECRET>,
//                         which the Worker's cron calls
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY   web push (bin/vapid-keys.mjs makes them); VAPID_SUBJECT
//                         who sends it (mailto:ADMIN_EMAIL unless set)
//   MAIL_FROM             the address emails come from (on a domain onboarded to Email Sending); without
//                         it, no email goes (each is logged as skipped), notifications by email are off
//   MAIL_URL              where the app posts an email for the Worker to send (cloud/emails.mjs,
//                         MI-44), with CRON_SECRET: <APP_ORIGIN>/internal/mail unless set
//   EMBED_URL, EMBED_KEY  the search by meaning's embeddings (cloud/embed.mjs), from a provider of
//                         OpenAI's embeddings API (<EMBED_URL>/v1/embeddings) and its key (MI-58);
//                         EMBED_MODEL the model there: Qwen3-Embedding-0.6B under the provider's name
//                         for it (qwen3-embedding-0-6b unless set; Cloudflare Workers AI's is
//                         @cf/qwen/qwen3-embedding-0.6b, at https://api.cloudflare.com/client/v4/accounts/<id>/ai).
//                         Without them, the search is by words alone
//   GITHUB_APP_ID, GITHUB_APP_SLUG, GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET,
//   GITHUB_APP_PRIVATE_KEY, GITHUB_APP_WEBHOOK_SECRET   the Mem-Island GitHub App, through which a
//                         person links GitHub (cloud/github-app.mjs; bin/github-app.mjs registers
//                         it). Without them, repositories are linked the old way, a webhook each
//   SUMMARY_API_KEY       the key of the model that summarizes documents and ADRs into a project's
//                         memory (cloud/summary.mjs); SUMMARY_URL its API (https://api.deepseek.com),
//                         SUMMARY_MODEL the model there (deepseek-flash). Without the key, no summaries
// The private parts' own variables (ADR-27, MI-144) are said in their files, which read them: Jev's in
// cloud/jev.mjs, the billing's in cloud/billing.mjs, the console's in cloud/console.mjs.
import { createAccounts } from './accounts.mjs';
import { createApp } from './api.mjs';
import { createDb } from './db.mjs';
import { createGithub } from './github.mjs';
import { createGithubApp } from './github-app.mjs';
import { createNotify } from './notify.mjs';
import { createCloudStore } from './store.mjs';
import { createSummarizer } from './summary.mjs';
import { embedderFromEnv } from './embed.mjs';
import { createMeaning } from './meaning.mjs';
import { createMeter } from './meter.mjs';
import { createEmails, createMailer } from './emails.mjs';
import { createWorkspaceSettings } from './workspace.mjs';
import { importExport } from './import.mjs';
// The parts that stay out of the open-source edition, each where it is here (ADR-27, MI-144): the
// billing, the console, Jev and what asks it. Without one, its variables do nothing.
import { PARTS } from './parts.mjs';

/**
 * The app `env` names. `auth` is sign-in inside the app (cloud/auth-server.mjs, MI-60), where the
 * server made one: its URL and its keys. Without it no token is known, and only /api/health answers.
 */
export function appFromEnv(env = process.env, log = (line) => console.log(line), { auth = null } = {}) {
  const db = createDb(env.DATABASE_URL ?? '');
  const { billing: paid, console: operator, jev: jevPart, assist: assistPart } = PARTS;
  // Each call to a model, counted against its workspace and month (MI-29).
  const meter = createMeter(db, { log });
  const plans = paid?.PLANS ?? null;
  const accounts = createAccounts(db, {
    adminEmail: env.ADMIN_EMAIL ?? '',
    tenant: { slug: env.TENANT_SLUG || 'main', name: env.TENANT_NAME || 'Mem-Island' },
    plans,
    trialDays: paid?.TRIAL_DAYS ?? null,
  });
  // The plans' numbers (cloud/plans.mjs, PLANS) into Postgres, which keeps them (MI-28): once, as it starts.
  accounts.syncPlans().catch((err) => log(`plans: ${err.code ?? ''} ${err.message}`));
  // Mem-Island's emails (MI-44): each from its template, through the Worker's Email Sending.
  const emails = createEmails(db, {
    mailer: createMailer({ url: env.MAIL_URL || (env.APP_ORIGIN ? `${env.APP_ORIGIN.replace(/\/+$/, '')}/internal/mail` : ''), secret: env.CRON_SECRET }),
    from: env.MAIL_FROM ?? '',
    appOrigin: env.APP_ORIGIN ?? '',
    mcpOrigin: env.MCP_ORIGIN ?? '',
    log,
  });
  // The daily cleanup (its path, /internal/backup, is the one it had when it backed up too), which the
  // Worker's cron calls: what the live updates keep, and MCP's calls and the emails' log past a year
  // (MI-25, MI-44), and the OAuth clients that registered themselves and never got a token (MI-174).
  // Recovery is the machine's backups (vps/backups/, MI-61).
  const daily = async () => ({
    pruned: await accounts.pruneChanges(),
    calls: await accounts.pruneCalls(),
    emails: await emails.prune(),
    clients: auth?.pruneClients ? await auth.pruneClients().catch((err) => (log(`auth: unused clients were not pruned: ${err.code ?? ''} ${err.message}`), null)) : null,
  });
  // The search by meaning's embeddings (MI-23), from EMBED_URL (MI-58).
  const embedder = embedderFromEnv(env, meter);
  const store = createCloudStore(db, { embedder, log });
  const vapid =
    env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
      ? { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || `mailto:${env.ADMIN_EMAIL ?? ''}` }
      : null;
  const jev = jevPart ? jevPart.jevFromEnv(env, { meter }) : null;
  const billing = paid ? paid.billingFromEnv(db, env, { emails, log }) : null;
  const app = createApp({
    store,
    accounts,
    github: createGithub(db),
    githubApp: createGithubApp({
      id: env.GITHUB_APP_ID,
      slug: env.GITHUB_APP_SLUG,
      clientId: env.GITHUB_APP_CLIENT_ID,
      clientSecret: env.GITHUB_APP_CLIENT_SECRET,
      privateKey: env.GITHUB_APP_PRIVATE_KEY,
      webhookSecret: env.GITHUB_APP_WEBHOOK_SECRET,
    }),
    notify: createNotify(db, { store, vapid, emails, mailFrom: env.MAIL_FROM ?? '', appOrigin: env.APP_ORIGIN ?? '', log }),
    assist: assistPart ? assistPart.createAssist(db, { jev, log }) : null,
    // The search by meaning's embeddings (MI-23), the core's.
    meaning: createMeaning(db, { embedder, log }),
    billing,
    plans,
    trialDays: paid?.TRIAL_DAYS ?? null,
    emails,
    // A project from its export's .zip, on the page (MI-41).
    importer: (as, buffer, options) => importExport(db, as, buffer, options),
    // The trials' ends (MI-35), with the notifications' job.
    trials: paid ? paid.createTrials(db, { emails, appOrigin: env.APP_ORIGIN ?? '', log }) : null,
    // A workspace's settings, its admins' (MI-34).
    workspace: createWorkspaceSettings(db, { emails, plans }),
    // The operator's console (MI-33, MI-42).
    operatorConsole: operator ? operator.consoleFromEnv(env, { accounts, emails, billing, plans }) : null,
    jev,
    summarizer: createSummarizer({ url: env.SUMMARY_URL, key: env.SUMMARY_API_KEY, model: env.SUMMARY_MODEL, meter }),
    config: {
      authUrl: auth ? auth.url : '',
      ...(auth ? { keys: auth.keys } : {}),
      appOrigin: env.APP_ORIGIN ?? '',
      mcpOrigin: env.MCP_ORIGIN ?? '',
      timeZone: env.TIME_ZONE || 'Europe/Athens',
      cronSecret: env.CRON_SECRET,
      daily,
    },
    log,
  });
  return { ...app, db, emails };
}

