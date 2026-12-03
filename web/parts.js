// The parts of the page that stay out of the open-source edition (ADR-27, MI-144): the operator's
// Console (ConsoleView.jsx) and the plans and checkout (WorkspacePlan.jsx). Each is in the bundle only
// where its file is (Vite's import.meta.glob finds nothing without it), and shows only where the API
// says its part is there too (GET /api/session: parts; a session that does not say is taken to have it).
import { cloud } from './legacy.js';

const found = import.meta.glob(['./ConsoleView.jsx', './WorkspacePlan.jsx'], { eager: true });
const on = (part) => cloud.session?.parts?.[part] !== false;

/** The Console's module, where it is here and the API has the console. */
export const consolePart = () => (on('console') ? (found['./ConsoleView.jsx'] ?? null) : null);

/** The plans' module (a workspace's plan, checkout, the trial's end), where it is here and the API has the billing. */
export const planPart = () => (on('billing') ? (found['./WorkspacePlan.jsx'] ?? null) : null);
