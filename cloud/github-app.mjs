// The Mem-Island GitHub App (ADR-2): a person links GitHub by installing it, from the page's
// Settings → GitHub, and a project links a repository one of their installations covers. The App
// is registered once, by the board's owner, from a manifest (bin/github-app.mjs), and the app
// has it from its environment:
//   GITHUB_APP_ID, GITHUB_APP_SLUG   its id and the name in its address (github.com/apps/<slug>)
//   GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET   its OAuth client, which tells the board
//                                    which installations the signed-in person may use
//   GITHUB_APP_PRIVATE_KEY           its private key (PEM, or the PEM in base64), which signs the
//                                    JWT that asks GitHub for an installation's token
//   GITHUB_APP_WEBHOOK_SECRET        what signs its deliveries (/api/github/app)
// Without them the page links repositories the old way, a webhook each (cloud/github.mjs).
import { createPrivateKey, createSign } from 'node:crypto';
import { HttpError } from '../core/board.mjs';

const API = 'https://api.github.com';
const WEB = 'https://github.com';
const PAGE = 100;
// A page of repositories at most for each installation: 1,000 is more than a person picks from.
const PAGES_MAX = 10;
const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;

const pemOf = (key) => {
  const text = String(key).trim();
  return text.startsWith('-----BEGIN') ? text : Buffer.from(text, 'base64').toString('utf8');
};

/** The App, or null when the app has not all of it. `fetch` and `now` are the tests'. */
export function createGithubApp({ id, slug, clientId, clientSecret, privateKey, webhookSecret, fetch = globalThis.fetch, now = () => Date.now() } = {}) {
  if (!id || !slug || !clientId || !clientSecret || !privateKey || !webhookSecret) return null;
  const key = createPrivateKey(pemOf(privateKey));
  // Installation tokens last an hour: kept until five minutes before.
  const tokens = new Map();

  /** The App's own JWT (RS256), good for nine minutes: GitHub takes ten at most. */
  function jwt() {
    const at = Math.floor(now() / 1000) - 60;
    const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const head = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iat: at, exp: at + 600, iss: String(id) })}`;
    return `${head}.${createSign('RSA-SHA256').update(head).sign(key, 'base64url')}`;
  }

  async function call(method, path, { auth, body } = {}) {
    let res;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'mem-island',
          Authorization: `Bearer ${auth}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new HttpError(502, 'github_unreachable');
    }
    return res;
  }

  async function installationToken(installation) {
    const kept = tokens.get(installation);
    if (kept && kept.until > now()) return kept.token;
    const res = await call('POST', `/app/installations/${installation}/access_tokens`, { auth: jwt() });
    if (res.status === 404) throw new HttpError(404, 'github_installation_gone');
    if (!res.ok) throw new HttpError(502, 'github_failed', { status: res.status });
    const { token, expires_at: expires } = await res.json();
    tokens.set(installation, { token, until: Date.parse(expires) - 5 * 60_000 });
    return token;
  }

  return {
    slug,
    clientId,
    webhookSecret,
    /** Where the page sends a person to install the App, or to change what it covers. */
    installUrl: `${WEB}/apps/${slug}/installations/new`,

    /**
     * The installations the person may use, from the code GitHub gave the page when it sent them
     * back: [{ id, account, type }]. The person's token is used for this alone and not kept.
     */
    async installationsFor(code) {
      if (!code || typeof code !== 'string' || code.length > 200) throw new HttpError(400, 'github_code');
      let res;
      try {
        res = await fetch(`${WEB}/login/oauth/access_token`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'mem-island' },
          body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
        });
      } catch {
        throw new HttpError(502, 'github_unreachable');
      }
      const answer = res.ok ? await res.json() : {};
      if (!answer.access_token) throw new HttpError(400, 'github_code');
      const found = [];
      for (let page = 1; page <= PAGES_MAX; page += 1) {
        const list = await call('GET', `/user/installations?per_page=${PAGE}&page=${page}`, { auth: answer.access_token });
        if (!list.ok) throw new HttpError(502, 'github_failed', { status: list.status });
        const { installations = [] } = await list.json();
        for (const i of installations) found.push({ id: Number(i.id), account: String(i.account?.login ?? ''), type: i.account?.type === 'Organization' ? 'Organization' : 'User' });
        if (installations.length < PAGE) break;
      }
      return found.filter((i) => Number.isSafeInteger(i.id) && i.account);
    },

    /** The repositories an installation covers, as owner/name. */
    async repositories(installation) {
      const token = await installationToken(installation);
      const repos = [];
      for (let page = 1; page <= PAGES_MAX; page += 1) {
        const res = await call('GET', `/installation/repositories?per_page=${PAGE}&page=${page}`, { auth: token });
        if (!res.ok) throw new HttpError(502, 'github_failed', { status: res.status });
        const { repositories = [] } = await res.json();
        for (const r of repositories) if (REPO.test(r.full_name ?? '')) repos.push({ repo: r.full_name.toLowerCase(), private: r.private === true });
        if (repositories.length < PAGE) break;
      }
      return repos.sort((a, b) => a.repo.localeCompare(b.repo));
    },

    /** Whether the installation covers owner/name: GitHub shows it to the installation's token. */
    async covers(installation, repo) {
      if (!REPO.test(repo ?? '')) return false;
      const res = await call('GET', `/repos/${repo}`, { auth: await installationToken(installation) });
      if (res.status === 404 || res.status === 403) return false;
      if (!res.ok) throw new HttpError(502, 'github_failed', { status: res.status });
      return true;
    },
  };
}
