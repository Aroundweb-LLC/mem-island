// The parts of Mem-Island that stay out of its open-source edition (ADR-27, MI-144), each loaded here
// alone and only where its files are present; without one, its feature is simply absent:
//   billing   the plans, Stripe and the trials (cloud/plans.mjs, stripe.mjs, billing.mjs, trials.mjs):
//             without it no plans, no limits and no trial, every workspace on comp
//   console   the operator's console (cloud/console.mjs): without it no /api/admin, and the page
//             shows no Console
//   jev       Jev (cloud/jev.mjs), which Related (related.mjs), the links of the same findings
//             (links.mjs) and the memory's assistant's advice (assist.mjs) ask: each its own part,
//             absent without Jev too
//   deploy    the watches of the machine the service runs on (cloud/backups.mjs, disk.mjs)
// Everything else imports them from here, never directly. A part is all its files or nothing: one
// that is there in part is an error, as is a file that is there but fails to load.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (name) => new URL(`./${name}`, import.meta.url);

/** The modules of `names`, by name, when all of them are here; null when none is. */
async function part(key, names) {
  const present = names.filter((name) => existsSync(fileURLToPath(here(name))));
  if (!present.length) return null;
  if (present.length < names.length) throw new Error(`parts: ${key} is here in part (${names.filter((n) => !present.includes(n)).join(', ')} missing)`);
  const modules = await Promise.all(names.map((name) => import(here(name).href)));
  return Object.assign({}, ...modules);
}

const jev = await part('jev', ['jev.mjs']);
const only = async (key, names) => (jev ? part(key, names) : null);

export const PARTS = Object.freeze({
  billing: await part('billing', ['plans.mjs', 'stripe.mjs', 'billing.mjs', 'trials.mjs']),
  console: await part('console', ['console.mjs']),
  jev,
  related: await only('related', ['related.mjs']),
  links: await only('links', ['links.mjs']),
  assist: await only('assist', ['assist.mjs']),
  deploy: await part('deploy', ['backups.mjs', 'disk.mjs']),
});
