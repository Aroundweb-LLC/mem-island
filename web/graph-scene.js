// Where the Graph tab of Entities gets its 3D scene (MI-142): web/graph3d.js, three.js with it,
// loaded on its own the first time the tab opens, where the browser draws WebGL. jsdom draws none:
// test/page.test.mjs puts a scene of its own here to see what the tab does with one.
export const graphScene = {
  /** Whether this browser draws WebGL at all. */
  webgl() {
    try {
      if (typeof window === 'undefined' || !(window.WebGL2RenderingContext || window.WebGLRenderingContext)) return false;
      const canvas = document.createElement('canvas');
      return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    } catch {
      return false;
    }
  },
  /** The module that draws: `createGraph(host, { onHover, onPick, onEmpty })`. */
  load: () => import('./graph3d.js'),
};
