// The hidden page the board draws its Mermaid diagrams in (MI-68, /diagram, core/csp.mjs): Mermaid
// measures and styles inline here, which the board's page refuses, and gives back the SVG, which
// the page shows as an image. Its font is the system's, which an SVG image has too.
import mermaid from 'mermaid';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
// Each kind of diagram at its own size, its labels SVG text, which an image draws everywhere.
const NATURAL = { useMaxWidth: false, htmlLabels: false };
const KINDS = ['sequence', 'class', 'state', 'er', 'gantt', 'journey', 'timeline', 'mindmap', 'gitGraph', 'pie', 'quadrantChart', 'requirement', 'architecture', 'block', 'sankey', 'xyChart', 'packet', 'kanban', 'radar'];

let count = 0;
let queue = Promise.resolve();

/** A diagram's SVG in a theme ('default' or 'dark'), one drawing at a time; it throws on a mistake. */
window.drawDiagram = (source, theme) => {
  const job = queue.then(async () => {
    mermaid.initialize({
      startOnLoad: false,
      suppressErrorRendering: true,
      securityLevel: 'strict',
      theme,
      fontFamily: FONT,
      htmlLabels: false,
      themeVariables: { fontFamily: FONT, fontSize: '14px' },
      // An edge's label on the page's own background, over the lines it sits on: the dark theme's
      // own is too light to read its text on.
      themeCSS: `.edgeLabel rect { fill: ${theme === 'dark' ? '#1f1f1f' : '#ffffff'} !important; opacity: 0.9 !important; }`,
      ...Object.fromEntries(KINDS.map((kind) => [kind, NATURAL])),
      flowchart: { ...NATURAL, wrappingWidth: 320, nodeSpacing: 40, rankSpacing: 56, padding: 12 },
    });
    count += 1;
    const { svg } = await mermaid.render(`diagram-${count}`, source);
    return svg;
  });
  queue = job.catch(() => null);
  return job;
};
