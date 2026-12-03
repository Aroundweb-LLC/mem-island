import { createReactComponent } from '@tabler/icons-react';

// Mem-Island's own icons, from its brand kit: drawn on Tabler's grid (24, a stroke of 2, round
// caps and joins) and made by Tabler's own factory, so they take the same props and sit beside
// its icons. Each names one of the board's concepts where the page names it.
const icon = (name, pascal, paths) =>
  createReactComponent(
    'outline',
    name,
    pascal,
    paths.map((d, i) => ['path', { d, key: `svg-${i}` }]),
  );

export const IconMemory = icon('memory', 'Memory', ['M4 11a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v7a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z', 'M6 6h12', 'M8 3h8']);

export const IconDecision = icon('decision', 'Decision', [
  'M12 20v-5',
  'M12 15l-5.5 -5.5',
  'M5 11l3 -3',
  'M12 15l4.1 -4.1',
  'M17.5 9.5m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
]);

export const IconSkill = icon('skill', 'Skill', [
  'M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-11a1 1 0 0 1 -1 -1v-14a1 1 0 0 1 1 -1',
  'M9 4v16',
  'M13 9.5v5l3.5 -2.5z',
]);

export const IconReviewFinding = icon('review-finding', 'ReviewFinding', ['M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0', 'M21 21l-6 -6', 'M10 7v3', 'M10 13v.01']);

export const IconVault = icon('vault', 'Vault', [
  'M3 6a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v11a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2z',
  'M12 11.5m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0',
  'M12 11.5l2 -2',
  'M6 19v2',
  'M18 19v2',
]);

export const IconAgentSession = icon('agent-session', 'AgentSession', [
  'M4 20v-12a3 3 0 0 1 3 -3h10a3 3 0 0 1 3 3v6a3 3 0 0 1 -3 3h-9l-4 3',
  'M8 9.5l2.5 1.5l-2.5 1.5',
  'M13 13h3',
]);
