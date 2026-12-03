import { useSyncExternalStore } from 'react';
import { getVersion, state, subscribe } from './legacy.js';

/** The page's state (legacy.js keeps it), drawn again whenever render() says it changed. */
export function useBoardState() {
  useSyncExternalStore(subscribe, getVersion);
  return state;
}

// The board's colours in Mantine's palette: the standard columns' and the tags' (project.json
// names the tags' colours as the page always has).
const STATUS_COLORS = { todo: 'gray', doing: 'blue', waiting: 'orange', done: 'green' };
const TAG_COLORS = { blue: 'blue', violet: 'violet', amber: 'orange', teal: 'teal', rose: 'pink', green: 'green', slate: 'gray' };

export const statusColor = (column) => (column.standard ? (STATUS_COLORS[column.id] ?? 'gray') : 'violet');
export const tagColor = (color) => TAG_COLORS[color] ?? 'gray';

/** Whether the project lets its agents read a part (tasks, decisions, reviews): all, unless kept. */
export const agentReads = (project, part) => project?.agentAccess?.[part] !== false;
