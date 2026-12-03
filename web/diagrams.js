// Diagrams in the board's Markdown (MI-68): a ```mermaid block, which markdown() marks
// `pre.kb-mermaid`, is drawn as a picture wherever the page shows Markdown. Mermaid draws in a
// hidden page of its own (/diagram, web/diagram-frame.js), loaded when the first such block
// appears: it styles inline as it measures, which this page's Content-Security-Policy refuses.
// The drawing comes back as SVG and is shown as an image (a data: URL, which img-src allows), so
// that none of its styles enters this page. Where it cannot be drawn (a mistake in it, or no
// SVG layout, as in jsdom), its source stays as code.

const drawn = new Map();
let frame = null;

const theme = () => (document.documentElement.getAttribute('data-mantine-color-scheme') === 'dark' ? 'dark' : 'default');

/** Whether this browser lays out SVG, which Mermaid measures its text with. */
const canDraw = () => typeof window !== 'undefined' && typeof window.SVGGraphicsElement?.prototype?.getBBox === 'function';

/** The hidden page's drawing function, the page loaded the first time. */
function drawer() {
  frame ??= new Promise((resolve, reject) => {
    const el = document.createElement('iframe');
    el.className = 'kb-diagram-frame';
    el.title = 'Diagrams';
    el.tabIndex = -1;
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('load', () => (el.contentWindow?.drawDiagram ? resolve(el.contentWindow.drawDiagram) : reject(new Error('no drawer'))));
    el.addEventListener('error', reject);
    el.src = '/diagram';
    document.body.append(el);
  });
  return frame;
}

/** A diagram's picture for a theme, as a data: URL; null when it cannot be drawn. Kept for the page's life. */
function picture(source, look) {
  const key = `${look}\n${source}`;
  if (!drawn.has(key)) {
    drawn.set(
      key,
      drawer()
        .then((draw) => draw(source, look))
        .then((svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`)
        .catch(() => null),
    );
  }
  return drawn.get(key);
}

/** Puts a block's picture in its place: a figure, its source kept for the other theme. */
async function draw(pre) {
  pre.dataset.drawing = 'true';
  const source = pre.textContent;
  const url = await picture(source, theme());
  if (!url || !pre.isConnected) return;
  const figure = document.createElement('figure');
  figure.className = 'kb-diagram';
  figure.dataset.source = source;
  const img = document.createElement('img');
  img.alt = 'A diagram';
  img.src = url;
  // A click shows it at its own size, to scroll across; another fits it again.
  img.addEventListener('click', () => figure.toggleAttribute('data-full'));
  figure.append(img);
  pre.replaceWith(figure);
}

/** Draws again, in the theme now, the diagrams in sight. */
async function redraw() {
  for (const figure of document.querySelectorAll('figure.kb-diagram')) {
    const url = await picture(figure.dataset.source, theme());
    const img = figure.querySelector('img');
    if (url && img) img.src = url;
  }
}

/**
 * Follows the page for diagrams: each `pre.kb-mermaid` that appears is drawn, and every one is
 * drawn again when the page changes between light and dark.
 */
export function followDiagrams() {
  if (!canDraw()) return;
  let pending = false;
  const scan = () => {
    pending = false;
    for (const pre of document.querySelectorAll('pre.kb-mermaid:not([data-drawing])')) draw(pre);
  };
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(scan);
  }).observe(document.body, { childList: true, subtree: true });
  new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-mantine-color-scheme'] });
  scan();
}
