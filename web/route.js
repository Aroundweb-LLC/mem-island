import { useEffect, useState } from 'react';

/**
 * The page's view, in the address after the project: #<project> is its tasks,
 * #<project>/schedule its schedule, #<project>/files/<id> one of its documents,
 * #<project>/adrs its decisions and #<project>/adrs/<n> one of them, #<project>/reviews the
 * findings of its code reviews, #<project>/reviews/runs the reviews and #<project>/reviews/<n>
 * one of them, #<project>/skills its skills, #<project>/skills/proposals those proposed,
 * #<project>/skills/templates the templates they start from and #<project>/skills/<id> one of
 * them (by its id: a name may be templates),
 * #<project>/settings[/<tab>] its settings, #<project>/vault[/<tab>] its vault,
 * #<project>/cards/<KEY> one of its cards, over the page it was opened from (over its tasks when
 * the address is the first one opened, MI-45),
 * #<project>/memory[/<tab>] its memory as a brief, what an agent gets of it (every session, taking a
 * card, when it asks) and what changed in its memory,
 * #<project>/entities its entities (the concepts it is about), #<project>/entities/graph them drawn
 * with their links (MI-142), #<project>/entities/changes what
 * changed in them and #<project>/entities/<id> one of them, #<project>/map its entities and decisions
 * drawn together, with what reaches an agent (MI-177: a wide screen's; a phone shows Decisions there),
 * #<project>/dashboard its dashboard (how work moves through it, and what waits on the user in it;
 * #<project>/inbox, the page it took the place of, opens it too) and #<project>/dashboard/insights
 * what work in it came to over a period, beside another, #<project>/agents the agents
 * at work in every project, #<project>/projects every project you see (the logo opens it, MI-80),
 * #<project>/account[/<tab>] the account and #<project>/console[/<tab>] the operator's console
 * (the project stays open beside them).
 */
export function parseRoute(hash = location.hash) {
  const [, view, id] = hash.slice(1).split('/');
  if (view === 'schedule') return { view: 'schedule' };
  if (view === 'dashboard' || view === 'inbox') return { view: 'dashboard', tab: id === 'insights' ? 'insights' : 'now' };
  if (view === 'agents') return { view: 'agents' };
  if (view === 'projects') return { view: 'projects' };
  if (view === 'cards' && id) {
    try {
      return { view: 'card', key: decodeURIComponent(id) };
    } catch {
      return { view: 'tasks' };
    }
  }
  // The memory's brief first (MI-47); what an agent receives (once `session`) beside it.
  if (view === 'memory') return { view: 'memory', tab: ['receives', 'card', 'asks', 'changes'].includes(id) ? id : id === 'session' ? 'receives' : 'brief' };
  if (view === 'settings') return { view: 'settings', tab: id || 'general' };
  if (view === 'vault') return { view: 'vault', tab: id || 'vars' };
  if (view === 'account') return { view: 'account', tab: id || 'account' };
  if (view === 'console') return { view: 'console', tab: id || 'overview' };
  if (view === 'adrs') return /^[1-9]\d{0,5}$/.test(id ?? '') ? { view: 'adr', number: Number(id) } : { view: 'adrs' };
  if (view === 'map') return { view: 'map' };
  // The skills.
  if (view === 'skills' && (id === 'templates' || id === 'proposals')) return { view: 'skills', tab: id };
  if (view === 'skills') return id ? { view: 'skill', id: decodeURIComponent(id) } : { view: 'skills', tab: 'project' };
  if (view === 'reviews') return /^[1-9]\d{0,5}$/.test(id ?? '') ? { view: 'review', number: Number(id) } : { view: 'reviews', tab: id === 'runs' ? 'runs' : 'findings' };
  if (view === 'entities') {
    if (!id || id === 'changes' || id === 'graph') return { view: 'entities', tab: id || 'all' };
    try {
      return { view: 'entity', id: decodeURIComponent(id) };
    } catch {
      return { view: 'entities', tab: 'all' };
    }
  }
  if (view === 'files' && id) {
    try {
      return { view: 'document', id: decodeURIComponent(id) };
    } catch {
      return { view: 'tasks' };
    }
  }
  return { view: 'tasks' };
}

/** The view, drawn again when the address changes. */
export function useRoute() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const changed = () => setTick((n) => n + 1);
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  return parseRoute();
}

/** A card's address (MI-45). */
export const cardHash = (projectId, key) => `#${encodeURIComponent(projectId ?? '')}/cards/${encodeURIComponent(key)}`;

/**
 * Goes to a view. From a card's address the card's place in the history is taken by the view, so
 * that Back comes to where the card was opened from.
 */
export function go(projectId, view = 'tasks', id = null) {
  const base = `#${encodeURIComponent(projectId ?? '')}`;
  const fromCard = parseRoute().view === 'card';
  const to = address(base, view, id);
  if (to === location.hash) return;
  if (fromCard) location.replace(to);
  else location.hash = to;
}

function address(base, view, id) {
  if (view === 'card') return `${base}/cards/${encodeURIComponent(id)}`;
  if (view === 'schedule') return `${base}/schedule`;
  if (view === 'dashboard') return `${base}/dashboard${id === 'insights' ? '/insights' : ''}`;
  if (view === 'agents') return `${base}/agents`;
  if (view === 'projects') return `${base}/projects`;
  if (view === 'memory') return `${base}/memory${id && id !== 'brief' ? `/${id}` : ''}`;
  if (view === 'document') return `${base}/files/${encodeURIComponent(id)}`;
  if (view === 'entities') return `${base}/entities${id === 'changes' || id === 'graph' ? `/${id}` : ''}`;
  if (view === 'entity') return `${base}/entities/${encodeURIComponent(id)}`;
  if (view === 'adrs') return `${base}/adrs`;
  if (view === 'adr') return `${base}/adrs/${id}`;
  if (view === 'map') return `${base}/map`;
  if (view === 'skills') return `${base}/skills${id === 'templates' || id === 'proposals' ? `/${id}` : ''}`;
  if (view === 'skill') return `${base}/skills/${encodeURIComponent(id)}`;
  if (view === 'reviews') return `${base}/reviews${id === 'runs' ? '/runs' : ''}`;
  if (view === 'review') return `${base}/reviews/${id}`;
  if (view === 'settings') return `${base}/settings${id && id !== 'general' ? `/${id}` : ''}`;
  if (view === 'vault') return `${base}/vault${id && id !== 'vars' ? `/${id}` : ''}`;
  if (view === 'account') return `${base}/account${id && id !== 'account' ? `/${id}` : ''}`;
  if (view === 'console') return `${base}/console${id && id !== 'overview' ? `/${id}` : ''}`;
  return base;
}
