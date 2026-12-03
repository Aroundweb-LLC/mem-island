'use strict';

// The two pages sign-in's OAuth provider (Better Auth, cloud/auth-server.mjs) sends an agent's user to, when the agent
// (any MCP client that signs in with OAuth) asks for access to the board through MCP: /login signs them in,
// /consent asks whether that agent may act as them. Both pass the signed request they were
// given (the query, as it is) back to it, on this origin under /auth.

const $ = (sel) => document.querySelector(sel);
const query = location.search.slice(1);
const params = new URLSearchParams(query);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (name === 'class') el.className = value;
    else if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (value === true) el.setAttribute(name, '');
    else el.setAttribute(name, value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false || child === '') continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

const MESSAGES = {
  INVALID_EMAIL_OR_PASSWORD: 'Wrong email or password.',
  EMAIL_NOT_VERIFIED: 'Verify your email in the board first.',
  network: 'The board does not answer. Try again.',
};

async function auth(method, path, body) {
  let res;
  try {
    res = await fetch(`/auth${path}`, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('network');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.code || `http_${res.status}`);
  return data;
}

/** Where sign-in says to go next. */
function follow(data) {
  if (data?.url) location.assign(data.url);
  else show('Done. You can close this window.');
}

function show(text, ...more) {
  $('#oauth').replaceChildren(h('div', { class: 'auth-form' }, h('p', {}, text), ...more));
}

function fail(err) {
  const el = $('#oauth-error');
  if (el) el.textContent = MESSAGES[err.message] ?? `Something went wrong (${err.message}).`;
}

async function login() {
  const session = await auth('GET', '/get-session').catch(() => null);
  if (session?.session) return follow(await auth('POST', '/oauth2/continue', { selected: true, oauth_query: query }));
  const email = h('input', { id: 'o-email', type: 'email', autocomplete: 'username', required: true });
  const password = h('input', { id: 'o-password', type: 'password', autocomplete: 'current-password', required: true });
  const submit = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
  // With GitHub, when this board signs people in with it: GitHub, then back to this page.
  const health = await fetch('/api/health', { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : {}))
    .catch(() => ({}));
  const github =
    health.github === true &&
    h(
      'button',
      {
        class: 'btn',
        type: 'button',
        onclick: async () => {
          try {
            follow(await auth('POST', '/sign-in/social', { provider: 'github', callbackURL: `${location.origin}${location.pathname}?${query}` }));
          } catch (err) {
            fail(err);
          }
        },
      },
      'Continue with GitHub',
    );
  const form = h(
    'form',
    {
      class: 'auth-form',
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        submit.disabled = true;
        try {
          const data = await auth('POST', '/sign-in/email', { email: email.value.trim(), password: password.value, oauth_query: query });
          follow(data.url ? data : await auth('POST', '/oauth2/continue', { selected: true, oauth_query: query }));
        } catch (err) {
          fail(err);
          submit.disabled = false;
        }
      },
    },
    h('h1', {}, 'Sign in to Mem-Island'),
    h('p', { class: 'muted' }, 'An agent asks to use the board as you. Sign in first; you choose what it may do next.'),
    h('label', { class: 'field', for: 'o-email' }, h('span', {}, 'Email'), email),
    h('label', { class: 'field', for: 'o-password' }, h('span', {}, 'Password'), password),
    h('p', { id: 'oauth-error', class: 'small error', role: 'alert' }),
    submit,
    github,
  );
  $('#oauth').replaceChildren(form);
  email.focus();
}

async function consent() {
  const clientId = params.get('client_id') ?? '';
  const client = await auth('GET', `/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`).catch(() => null);
  const redirect = (() => {
    try {
      return new URL(params.get('redirect_uri') ?? '');
    } catch {
      return null;
    }
  })();
  const local = redirect && ['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname);
  // A client known by its metadata document is named by the site that serves it; one that registered
  // itself (MI-174) gave its name itself, and nothing checks it.
  const site = (() => {
    try {
      const url = new URL(clientId);
      return url.protocol === 'https:' ? url.host : '';
    } catch {
      return '';
    }
  })();
  const answer = async (accept) => {
    for (const b of document.querySelectorAll('button')) b.disabled = true;
    try {
      follow(await auth('POST', '/oauth2/consent', { accept, oauth_query: query }));
    } catch (err) {
      fail(err);
      for (const b of document.querySelectorAll('button')) b.disabled = false;
    }
  };
  $('#oauth').replaceChildren(
    h(
      'div',
      { class: 'auth-form' },
      h('h1', {}, 'Allow access to your board?'),
      h('p', {}, h('strong', {}, client?.client_name || 'An application'), ' asks to read and change your cards as you, through MCP.'),
      site
        ? h('p', { class: 'small muted' }, `Its name comes from ${site}, which vouches for it.`)
        : h('p', { class: 'small warn' }, 'It gave this name itself, and Mem-Island cannot check it: allow it only if you know which program asks.'),
      h('p', { class: 'small muted' }, `It will get the answer at ${redirect ? redirect.host || redirect.protocol : 'an address it gave'}.`),
      local && h('p', { class: 'small muted' }, 'That is a program on your own computer, such as a coding agent. Allow it only if you just started it.'),
      h('p', { class: 'small muted' }, 'It sees the projects you can see. It cannot open any vault.'),
      h('p', { id: 'oauth-error', class: 'small error', role: 'alert' }),
      h(
        'p',
        { class: 'auth-links' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => answer(true) }, 'Allow'),
        h('button', { class: 'btn', type: 'button', onclick: () => answer(false) }, 'Deny'),
      ),
    ),
  );
}

(location.pathname.startsWith('/consent') ? consent() : login()).catch(fail);
