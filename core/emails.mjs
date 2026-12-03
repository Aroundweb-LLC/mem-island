// Mem-Island's emails (MI-44): each kind it sends, the placeholders its template takes (with a
// sample of each, for the console's preview) and its default subject and body, in Markdown; and
// how a template and its values become an email, in HTML and in plain text. The operator edits
// the templates in the console (app.email_templates keeps them); the defaults stay here. The
// app sends with it and the page draws its preview with it. Everything here is in English.
import { HttpError } from './board.mjs';
import { markdown } from './markdown.mjs';

export const EMAIL_SUBJECT_MAX = 200;
export const EMAIL_BODY_MAX = 20_000;

const LINK = 'https://app.mem-island.com/';

/**
 * Each email: its tab's name, when it goes, whether the operator may turn it off, whether sign-in
 * asks for it (`auth`: its codes, cloud/auth-server.mjs), its placeholders with a sample of
 * each, and its default subject and body.
 */
export const EMAILS = [
  {
    kind: 'welcome',
    label: 'Welcome',
    when: 'A new account, once its address is verified and it can use the board.',
    optional: true,
    placeholders: { name: 'Ada', link: LINK, mcp: 'https://mcp.mem-island.com/mcp' },
    subject: 'Welcome to Mem-Island',
    body: `Hello {{name}},

Your Mem-Island account is ready. Mem-Island keeps your project's memory, so that every agent you work with knows what the last one learned.

[Open your board]({{link}})

To connect an agent, add Mem-Island's MCP server: \`{{mcp}}\``,
  },
  {
    kind: 'invitation',
    label: 'Invitation',
    when: 'Someone without a place there yet is invited into a workspace or a project.',
    optional: true,
    placeholders: { inviter: 'Ada Lovelace', into: 'the project Analytical Engine', role: 'editor', email: 'grace@example.com', link: LINK },
    subject: '{{inviter}} invited you to Mem-Island',
    body: `Hello,

{{inviter}} invited you to {{into}} on Mem-Island, as {{role}}.

Sign up or sign in with this address, {{email}}, and you are in.

[Open Mem-Island]({{link}})`,
  },
  {
    kind: 'verify_email',
    label: 'Verification code',
    when: 'Sign-in asks for it: an address to verify, at sign-up or sign-in.',
    auth: true,
    placeholders: { name: 'Ada', code: '482913', minutes: '5' },
    subject: 'Your Mem-Island code: {{code}}',
    body: `Hello {{name}},

Your code to verify this address on Mem-Island:

**{{code}}**

It works for {{minutes}} minutes. If you did not ask for it, ignore this email.`,
  },
  {
    kind: 'reset_password',
    label: 'Password reset',
    when: 'Sign-in asks for it: someone asked to set a new password.',
    auth: true,
    placeholders: { name: 'Ada', code: '482913', minutes: '5' },
    subject: 'Reset your Mem-Island password',
    body: `Hello {{name}},

Your code to set a new password on Mem-Island:

**{{code}}**

It works for {{minutes}} minutes. If you did not ask for it, ignore this email: your password stays as it is.`,
  },
  {
    kind: 'sign_in_code',
    label: 'Sign-in code',
    when: 'Sign-in asks for it: a code to sign in with.',
    auth: true,
    placeholders: { name: 'Ada', code: '482913', minutes: '5' },
    subject: 'Your Mem-Island sign-in code: {{code}}',
    body: `Hello {{name}},

Your code to sign in to Mem-Island:

**{{code}}**

It works for {{minutes}} minutes. If you did not ask for it, ignore this email.`,
  },
  {
    kind: 'trial_ending',
    label: 'Trial ending',
    when: "A workspace's trial ends in a few days, and on its last day: to its admins.",
    optional: true,
    placeholders: { name: 'Ada', workspace: 'Analytical Engine', when: 'in 3 days', date: '18 November 2026', link: LINK },
    subject: 'Your Mem-Island trial ends {{when}}',
    body: `Hello {{name}},

The trial of your workspace {{workspace}} ends {{when}}, on {{date}}. Choose a plan to keep working: your projects, memory and history stay as they are.

[Choose a plan]({{link}})

Without a plan the workspace becomes read only: everything stays readable, and you can export it.`,
  },
  {
    kind: 'trial_ended',
    label: 'Trial ended',
    when: "A workspace's trial ended without a plan, and it became read only: to its admins.",
    optional: true,
    placeholders: { name: 'Ada', workspace: 'Analytical Engine', date: '18 November 2026', link: LINK },
    subject: 'Your Mem-Island workspace is read only',
    body: `Hello {{name}},

The trial of your workspace {{workspace}} ended on {{date}}, and it is read only now: its projects and memory stay readable, and you can export them, but nothing changes until it has a plan.

Choose one and it is whole again at once.

[Choose a plan]({{link}})`,
  },
  {
    kind: 'payment_failed',
    label: 'Payment failed',
    when: "Stripe could not take a workspace's payment: to its admins. Stripe tries again.",
    optional: true,
    placeholders: { name: 'Ada', workspace: 'Analytical Engine', link: LINK },
    subject: 'Mem-Island: a payment for {{workspace}} failed',
    body: `Hello {{name}},

Stripe could not take the payment for your workspace {{workspace}}. It will try again; update the card before then to keep the workspace whole.

[Update the card]({{link}})`,
  },
  {
    kind: 'subscription_canceled',
    label: 'Subscription canceled',
    when: "A workspace's subscription ended: to its admins.",
    optional: true,
    placeholders: { name: 'Ada', workspace: 'Analytical Engine', link: LINK },
    subject: 'Mem-Island: the subscription of {{workspace}} ended',
    body: `Hello {{name}},

The subscription of your workspace {{workspace}} ended, and the workspace is read only now: its projects and memory stay readable, and you can export them.

Choose a plan again and it is whole at once.

[Choose a plan]({{link}})`,
  },
  {
    kind: 'digest',
    label: 'Notifications',
    when: "What is new on a person's Dashboard, when they asked for it by email (Account → Notifications).",
    optional: true,
    placeholders: {
      summary: '2 new for you',
      title: '2 new for you',
      items: [
        { text: 'Aegis: AE-12 Sign-in with passkeys is in Waiting', url: `${LINK}#aegis/dashboard` },
        { text: 'Aegis: ADR-4 waits for your decision: Passkeys first', url: `${LINK}#aegis/adrs/4` },
      ],
      dashboard: `${LINK}#aegis/dashboard`,
      settings: `${LINK}#aegis/account/notifications`,
    },
    subject: 'Mem-Island: {{summary}}',
    body: `{{title}}:

{{items}}

[Your dashboard]({{dashboard}}) · [These emails]({{settings}})`,
  },
  {
    kind: 'project_deleted',
    label: 'Project deleted',
    when: 'An owner deleted a project: to its other members.',
    optional: true,
    placeholders: { name: 'Grace', project: 'Analytical Engine', workspace: 'Babbage & Co', by: 'Ada Lovelace' },
    subject: 'Mem-Island: the project {{project}} was deleted',
    body: `Hello {{name}},

{{by}} deleted the project {{project}} of {{workspace}}, and everything of it went with it: its cards, memory, documents, decisions and vault. It cannot be brought back.

If this surprises you, ask {{by}}.`,
  },
  {
    kind: 'operator_alert',
    label: 'Operator alert',
    when: "The operator signed in to the console, or changed something there: to the operator.",
    placeholders: { event: 'Signed in to the console', who: 'owner@example.com', at: '8 November 2026, 14:02 UTC', address: '203.0.113.7', details: '' },
    subject: 'Mem-Island console: {{event}}',
    body: `{{event}}

- Who: {{who}}
- When: {{at}}
- From: {{address}}

{{details}}

If this was not you, sign out everywhere and change the password at once.`,
  },
  {
    kind: 'disk_alert',
    label: 'Disk alert',
    when: "The machine's disk is fuller than its limit: to the operator, again each day while it lasts.",
    placeholders: { machine: 'mem-island', path: '/', percent: '83', limit: '80', free: '12.4 GB', size: '75.0 GB', at: '2026-11-10 10:00 UTC' },
    subject: 'Mem-Island: the disk of {{machine}} is {{percent}}% full',
    body: `The disk of **{{machine}}** is {{percent}}% full, past its limit of {{limit}}%.

- Filesystem: {{path}}
- Free: {{free}} of {{size}}
- Measured: {{at}}

Postgres stops when the disk is full. Free some space, or make the disk bigger. This comes again each day while the disk stays past its limit.`,
  },
  {
    kind: 'backup_alert',
    label: 'Backup alert',
    when: "The machine's backups are not as they should be (archiving off or failing, or the nightly backup late): to the operator, again each day while it lasts.",
    placeholders: { machine: 'mem-island', problems: 'The last base backup finished at 2026-11-08 01:30 UTC, more than 26 hours ago.', at: '2026-11-10 10:00 UTC' },
    subject: 'Mem-Island: the backups of {{machine}} need a look',
    body: `The backups of **{{machine}}** are not as they should be.

{{problems}}

Measured: {{at}}

Until this is put right, a restore may lose what changed since. The runbook is in the project's Files, under Runbooks. This comes again each day while it lasts.`,
  },
];

export const EMAIL_KINDS = EMAILS.map((e) => e.kind);
export const emailOf = (kind) => EMAILS.find((e) => e.kind === kind) ?? null;

const PLACEHOLDER = /\{\{\s*([a-z_]+)\s*\}\}/g;
// A link's address: the web's, or mail's.
const SAFE_URL = /^(https?:\/\/|mailto:)[^\s<>"]+$/i;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const valueText = (v) => (v == null || Array.isArray(v) ? '' : String(v));

/**
 * What the console saves for an email: its subject (a line) and body within their limits, using
 * only the placeholders its kind takes (else unknown_placeholder), and on or off where it may be off.
 */
export function emailTemplateInput(kind, input) {
  const email = emailOf(kind);
  if (!email) throw new HttpError(404, 'email_not_found');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'invalid_body');
  const subject = typeof input.subject === 'string' ? input.subject.replace(/\s+/g, ' ').trim() : '';
  const body = typeof input.body === 'string' ? input.body.replace(/\r\n?/g, '\n').trim() : '';
  if (!subject || subject.length > EMAIL_SUBJECT_MAX) throw new HttpError(400, 'invalid_subject');
  if (!body || body.length > EMAIL_BODY_MAX) throw new HttpError(400, 'invalid_email_body');
  for (const [, name] of `${subject}\n${body}`.matchAll(PLACEHOLDER)) {
    if (!(name in email.placeholders)) throw new HttpError(400, 'unknown_placeholder', { placeholder: name });
  }
  const enabled = input.enabled ?? true;
  if (typeof enabled !== 'boolean' || (!enabled && !email.optional)) throw new HttpError(400, 'invalid_enabled');
  return { subject, body, enabled };
}

const itemsText = (items) => items.map((i) => `- ${valueText(i.text)}${i.url ? `\n  ${i.url}` : ''}`).join('\n');
const itemsHtml = (items) =>
  `<ul>${items.map((i) => `<li>${esc(valueText(i.text))}${SAFE_URL.test(i.url ?? '') ? ` <a href="${esc(i.url)}">Open</a>` : ''}</li>`).join('')}</ul>`;

/**
 * An email of `kind` from its template ({ subject, body }) and `values`: its subject, its plain
 * text, its HTML, and `content`, the HTML of its body alone (the console's preview). A value is
 * text, never markup; `items` (a list of { text, url }) is a list on a line of its own; a link's
 * address goes only to the web or to mail.
 */
export function renderEmail(template, values = {}) {
  const subject = template.subject
    .replace(PLACEHOLDER, (_, name) => valueText(values[name]))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, EMAIL_SUBJECT_MAX);
  const text = `${template.body
    .replace(PLACEHOLDER, (_, name) => (Array.isArray(values[name]) ? itemsText(values[name]) : valueText(values[name])))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1: $2')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`;
  // The values go in after the Markdown is made, as text: none of them becomes markup.
  const names = [];
  const source = template.body
    .replace(/\]\(\{\{\s*([a-z_]+)\s*\}\}\)/g, (_, name) => `](${SAFE_URL.test(valueText(values[name])) ? valueText(values[name]) : '#'})`)
    .replace(PLACEHOLDER, (_, name) => `${names.push(name) - 1}`);
  const content = markdown(source)
    .replace(/<p>(\d+)<\/p>/g, (all, i) => (Array.isArray(values[names[i]]) ? itemsHtml(values[names[i]]) : all))
    .replace(/(\d+)/g, (_, i) => esc(valueText(values[names[i]])))
    // A line left empty by an empty value.
    .replace(/<p>\s*<\/p>/g, '');
  return { subject, text, content, html: emailHtml(content, subject) };
}

/** An email's sample, as the console previews it: its template with each placeholder's sample. */
export const sampleEmail = (kind, template) => renderEmail(template, emailOf(kind)?.placeholders ?? {});

/** The page around an email's body: Mem-Island's name above, its address below, styled inline for mail clients. */
export function emailHtml(content, title = 'Mem-Island') {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>a{color:#0f4a5a}p{margin:0 0 14px}ul{margin:0 0 14px;padding-left:20px}li{margin:0 0 6px}code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;background:#eef2f3;padding:1px 4px;border-radius:3px}strong{font-size:17px}</style></head>
<body style="margin:0;padding:0;background:#f2f5f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f6;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1d2a30">
<tr><td style="padding:18px 28px;border-bottom:1px solid #e3e8ea;font-weight:600;font-size:16px;color:#0f4a5a">Mem-Island</td></tr>
<tr><td style="padding:24px 28px 10px">${content}</td></tr>
<tr><td style="padding:14px 28px;border-top:1px solid #e3e8ea;font-size:12px;color:#6b7b82">Mem-Island · <a href="https://mem-island.com" style="color:#6b7b82">mem-island.com</a></td></tr>
</table></td></tr></table></body></html>`;
}
