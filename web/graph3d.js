// The entities' graph in 3D (MI-142), and the Map's (MI-177): three.js, three-forcegraph's layout
// (d3-force-3d) and three-spritetext's names, loaded on their own when a graph first opens
// (web/graph-scene.js). None of them adds a <style>, which the page's Content-Security-Policy refuses:
// 3d-force-graph does, so it is not used. Everything around the drawing (what a click means, the
// tooltip, the modal) is web/EntityGraph.jsx's and web/MapView.jsx's; this draws, flies the camera,
// and says what is under the pointer.
import {
  AmbientLight,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OctahedronGeometry,
  PerspectiveCamera,
  Raycaster,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import ThreeForceGraph from 'three-forcegraph';
import SpriteText from 'three-spritetext';

// How much of an entity, a name and a link shows while another is in focus and they are not near it.
const FADED = { node: 0.12, label: 0.1, link: 0.06 };
// How much shows of what the Map says reaches no agent (MI-177): a node marked `dim`, and its links.
const DIM = { node: 0.16, label: 0.22, link: 0.1 };
// A halo's opacity at its strongest (`halo` 1): on the Map, a decision whole in the memory.
const HALO = 0.24;
// How far a press may move and still be a click (px), and how long the camera takes to fly (ms).
const CLICK = 5;
const FLY = 900;

const COLOURS = {
  light: { label: '#25262b', link: '#adb5bd', lit: '#495057' },
  dark: { label: '#dee2e6', link: '#868e96', lit: '#dee2e6' },
};

const idOf = (end) => (end && typeof end === 'object' ? end.id : end);
const ease = (t) => 1 - (1 - t) ** 3;
const rgba = (hex, alpha) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${alpha})`;
const at = (n) => new Vector3(n.x || 0, n.y || 0, n.z || 0);
/** A node's body: a decision a gem, an entity a sphere. */
const geometryOf = (node) => (node.shape === 'decision' ? new OctahedronGeometry(node.radius * 1.35) : new SphereGeometry(node.radius, 24, 16));

/**
 * Draws the graph into `host` (an element the page sizes). Its nodes are `{ id, name, kind, line,
 * color, radius }`, and on the Map also `shape` ('decision' for a gem), `dim` (faded: it reaches no
 * agent) and `halo` (0 to 1, a glow around it); its links `{ id, source, target, label, note }` by
 * their ends' ids, and on the Map also `color`, `dim` and `arrow` (false for none). It tells `onHover`
 * what is under the pointer (`{ type: 'node' | 'link', data, x, y }`, or null), `onPick` the node
 * clicked, `onEmpty` a click on nothing. Throws where WebGL cannot start.
 */
export function createGraph(host, { onHover = () => {}, onPick = () => {}, onEmpty = () => {} } = {}) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.className = 'kb-graph-canvas';
  host.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.5, 20000);
  camera.position.set(0, 0, 320);
  scene.add(camera);
  scene.add(new AmbientLight(0xffffff, 1.6));
  // The light comes from over the viewer's shoulder, wherever the camera turns.
  const light = new DirectionalLight(0xffffff, 1.7);
  light.position.set(0.5, 0.8, 1);
  camera.add(light);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.rotateSpeed = 0.7;
  controls.screenSpacePanning = true;
  controls.minDistance = 15;
  controls.maxDistance = 6000;

  let theme = 'light';
  let colours = COLOURS.light;
  let font = 'system-ui';
  try {
    font = getComputedStyle(host).fontFamily || font;
  } catch {
    // Its own default, then.
  }
  let byId = new Map();
  let links = [];
  const parts = new Map(); // a node's body (a sphere or a gem), its name and its halo, by its id
  let focused = null;
  let near = new Set();
  let hovered = null;
  let dirty = true;
  let flight = null;
  // Whether the user moved the camera: if not, the whole graph is framed again once the layout settles.
  let touched = false;
  let framed = false;

  const nodeState = (id) => (!focused ? 'normal' : near.has(id) ? 'lit' : 'faded');
  const touches = (link) => idOf(link.source) === focused || idOf(link.target) === focused;
  // A link the Map dims stays dim near the focus too, as its ends do.
  const linkState = (link) => (focused && !touches(link) ? 'faded' : link.dim ? 'dim' : focused ? 'lit' : 'normal');
  const linkOpacity = { faded: FADED.link, dim: DIM.link, lit: 0.95, normal: 0.55 };
  const linkColour = (link, state) => (state === 'lit' ? colours.lit : link.color ?? colours.link);
  const linkMaterials = new Map();
  const linkMaterial = (link, state) => {
    const colour = linkColour(link, state);
    const key = `${colour} ${state}`;
    if (!linkMaterials.has(key)) {
      linkMaterials.set(key, new MeshLambertMaterial({ color: colour, transparent: true, opacity: linkOpacity[state], depthWrite: false }));
    }
    return linkMaterials.get(key);
  };
  const arrowOpacity = { faded: FADED.link, dim: DIM.link, lit: 1, normal: 0.8 };
  const arrowColour = (link) => {
    const state = linkState(link);
    return rgba(linkColour(link, state), arrowOpacity[state]);
  };

  /** A halo around a node, as strong as its `halo`; under the pointer it is the node, never in its way. */
  function haloOf(node) {
    const halo = new Mesh(new SphereGeometry(node.radius * 2.1, 24, 16), new MeshBasicMaterial({ color: node.color, transparent: true, opacity: HALO * node.halo, depthWrite: false }));
    halo.raycast = () => {};
    halo.renderOrder = 1;
    return halo;
  }

  /** A node: a sphere (an entity) or a gem (a decision) in its colour, its name above it, a halo when it has one. */
  function nodeObject(node) {
    const group = new Group();
    const body = new Mesh(geometryOf(node), new MeshLambertMaterial({ color: node.color, transparent: true, opacity: 1 }));
    const label = new SpriteText(node.name, 7, colours.label);
    label.fontFace = font;
    label.fontWeight = '600';
    label.material.depthWrite = false;
    label.renderOrder = 2;
    label.position.y = node.radius * (node.shape === 'decision' ? 1.35 : 1) + 6;
    group.add(body, label);
    const halo = node.halo > 0 ? haloOf(node) : null;
    if (halo) group.add(halo);
    parts.set(node.id, { body, label, halo });
    return group;
  }

  /** A node's body, name and halo made again where its shape, size or halo changed. */
  function reshape(part, was, next) {
    if (was.radius !== next.radius || was.shape !== next.shape) {
      part.body.geometry.dispose();
      part.body.geometry = geometryOf(next);
      part.label.position.y = next.radius * (next.shape === 'decision' ? 1.35 : 1) + 6;
    }
    if (was.radius !== next.radius || (was.halo ?? 0) !== (next.halo ?? 0) || was.color !== next.color) {
      if (part.halo) {
        part.halo.removeFromParent();
        part.halo.geometry.dispose();
        part.halo.material.dispose();
        part.halo = null;
      }
      if (next.halo > 0) {
        part.halo = haloOf(next);
        part.body.parent?.add(part.halo);
      }
    }
  }

  const graph = new ThreeForceGraph()
    .nodeId('id')
    .nodeRelSize(1)
    // The arrows stop at a node's surface: its radius is the cube root of its value.
    .nodeVal((n) => (n.radius * (n.shape === 'decision' ? 1.1 : 1)) ** 3)
    .nodeThreeObject(nodeObject)
    .linkWidth((link) => (link.arrow === false ? 0.7 : 1.1))
    .linkResolution(5)
    // An arrow's opacity is three times this, by the alpha of its colour.
    .linkOpacity(1 / 3)
    .linkMaterial((link) => linkMaterial(link, linkState(link)))
    .linkDirectionalArrowLength((link) => (link.arrow === false ? 0 : 7))
    .linkDirectionalArrowRelPos(1)
    .linkDirectionalArrowResolution(10)
    .linkDirectionalArrowColor(arrowColour)
    .warmupTicks(60)
    .cooldownTicks(500)
    .cooldownTime(8000)
    .onEngineTick(() => {
      dirty = true;
    })
    // New data has its objects now: they take the focus as it is, and the first drawing is framed at once.
    .onFinishUpdate(() => {
      applyFocus();
      if (!framed) flyTo(viewOf(frameOf([...byId.keys()])), 0);
    })
    .onEngineStop(() => {
      dirty = true;
      if (!touched && !focused) flyTo(viewOf(frameOf([...byId.keys()])));
    });
  // A node with no links (a decision about no entity, on the Map) is pushed off only so far: past
  // this the rest no longer repels it, and the whole stays framed close.
  graph.d3Force('charge').strength(-160).distanceMax(240);
  graph.d3Force('link').distance(55);
  scene.add(graph);

  // The labels of the links near the entity in focus, at the middle of each.
  const linkLabels = new Group();
  scene.add(linkLabels);
  function clearLinkLabels() {
    for (const sprite of [...linkLabels.children]) {
      linkLabels.remove(sprite);
      sprite.material.map?.dispose();
      sprite.material.dispose();
    }
  }
  function placeLinkLabels() {
    for (const sprite of linkLabels.children) {
      const { source, target } = sprite.userData.link;
      if (typeof source !== 'object' || typeof target !== 'object') continue;
      sprite.position.copy(at(source).add(at(target)).multiplyScalar(0.5));
      sprite.position.y += 3.5;
    }
  }

  /** The sphere around these entities, where the layout has put them. */
  function frameOf(ids) {
    const nodes = ids.map((id) => byId.get(id)).filter((n) => n && Number.isFinite(n.x));
    if (!nodes.length) return null;
    const center = nodes.reduce((sum, n) => sum.add(at(n)), new Vector3()).divideScalar(nodes.length);
    const radius = nodes.reduce((most, n) => Math.max(most, center.distanceTo(at(n)) + n.radius + 10), 0);
    return { center, radius: Math.max(radius, 35) };
  }
  /** Where the camera sees the whole of a frame, from the side it looks from now. */
  function viewOf(frame) {
    if (!frame) return null;
    const vertical = (camera.fov * Math.PI) / 180;
    const narrowest = Math.min(vertical, 2 * Math.atan(Math.tan(vertical / 2) * camera.aspect));
    const distance = (frame.radius / Math.sin(narrowest / 2)) * 1.02;
    const from = camera.position.clone().sub(controls.target);
    if (from.lengthSq() < 1e-6) from.set(0, 0, 1);
    return { target: frame.center.clone(), position: frame.center.clone().add(from.normalize().multiplyScalar(distance)) };
  }
  function flyTo(view, ms = FLY) {
    if (!view) return;
    framed = true;
    if (!ms) {
      flight = null;
      camera.position.copy(view.position);
      controls.target.copy(view.target);
      controls.update();
      dirty = true;
      return;
    }
    flight = { from: { position: camera.position.clone(), target: controls.target.clone() }, to: view, start: performance.now(), ms };
  }

  /**
   * The node in focus and its neighbours as they are, the rest faded; the links between them named.
   * What the Map dims stays dim whatever the focus, and fades further where the focus fades it.
   */
  function applyFocus() {
    for (const [id, { body, label, halo }] of parts) {
      const faded = nodeState(id) === 'faded';
      const dim = Boolean(byId.get(id)?.dim);
      const opacity = Math.min(faded ? FADED.node : 1, dim ? DIM.node : 1);
      body.material.opacity = opacity;
      body.material.depthWrite = opacity === 1;
      label.material.opacity = Math.min(faded ? FADED.label : 1, dim ? DIM.label : 1);
      if (halo) halo.material.opacity = HALO * (byId.get(id)?.halo ?? 0) * (faded ? FADED.node : 1);
    }
    for (const link of links) {
      const state = linkState(link);
      const line = link.__lineObj;
      if (line) (line.children?.length ? line.children[0] : line).material = linkMaterial(link, state);
      const arrow = link.__arrowObj;
      if (arrow) {
        arrow.material.color.set(linkColour(link, state));
        arrow.material.opacity = arrowOpacity[state];
      }
    }
    clearLinkLabels();
    if (focused) {
      for (const link of links) {
        if (!link.label || !touches(link)) continue;
        const sprite = new SpriteText(link.label, 5, colours.lit);
        sprite.fontFace = font;
        sprite.fontWeight = '500';
        sprite.material.depthWrite = false;
        sprite.renderOrder = 3;
        sprite.userData.link = link;
        linkLabels.add(sprite);
      }
      placeLinkLabels();
    }
    dirty = true;
  }

  function setFocus(id) {
    focused = id && byId.has(id) ? id : null;
    near = new Set(focused ? [focused] : []);
    if (!focused) return;
    for (const link of links) {
      const from = idOf(link.source);
      const to = idOf(link.target);
      if (from === focused) near.add(to);
      if (to === focused) near.add(from);
    }
  }

  function setHovered(id) {
    if (hovered === id) return;
    if (hovered && parts.has(hovered)) parts.get(hovered).body.material.emissive.setHex(0x000000);
    hovered = id;
    if (id && parts.has(id)) parts.get(id).body.material.emissive.setHex(theme === 'dark' ? 0x444444 : 0x333333);
    dirty = true;
  }

  // What is under the pointer: an entity before the link it sits on, never what is hidden.
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  function hit(event) {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    pointer.set(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    for (const found of raycaster.intersectObject(graph, true)) {
      let shown = true;
      let owner = null;
      for (let o = found.object; o && o !== graph; o = o.parent) {
        if (!o.visible) shown = false;
        if (!owner && o.__graphObjType) owner = o;
      }
      if (shown && owner) return { type: owner.__graphObjType, data: owner.__data, x: event.clientX - box.left, y: event.clientY - box.top };
    }
    return null;
  }

  let press = null;
  const onPointerMove = (event) => {
    if (press) return;
    const found = hit(event);
    setHovered(found?.type === 'node' ? found.data.id : null);
    canvas.dataset.hover = found ? found.type : '';
    onHover(found);
  };
  const onPointerLeave = () => {
    setHovered(null);
    canvas.dataset.hover = '';
    onHover(null);
  };
  const onPointerDown = (event) => {
    press = event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
    if (event.button !== 0) touched = true;
    onHover(null);
  };
  const onPointerUp = (event) => {
    if (!press) return;
    const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK;
    press = null;
    if (moved) {
      touched = true;
      return;
    }
    const found = hit(event);
    if (found?.type === 'node') onPick(found.data.id);
    else if (!found) onEmpty();
  };
  const onWheel = () => {
    touched = true;
    flight = null;
  };
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: true });
  controls.addEventListener('change', () => {
    dirty = true;
  });

  const resize = () => {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    dirty = true;
  };
  const watch = new ResizeObserver(resize);
  watch.observe(host);
  resize();

  // Drawn while something moves (the layout, the camera, a flight), and not again until it does.
  let frame = 0;
  const loop = (now) => {
    frame = requestAnimationFrame(loop);
    if (flight) {
      const t = Math.min(1, (now - flight.start) / flight.ms);
      camera.position.lerpVectors(flight.from.position, flight.to.position, ease(t));
      controls.target.lerpVectors(flight.from.target, flight.to.target, ease(t));
      if (t >= 1) flight = null;
      dirty = true;
    }
    graph.tickFrame();
    controls.update();
    if (!dirty) return;
    dirty = false;
    placeLinkLabels();
    renderer.render(scene, camera);
  };
  frame = requestAnimationFrame(loop);

  return {
    /** The nodes and links to draw: those already drawn keep their place, so the layout goes on from there. */
    setData(nextNodes, nextLinks) {
      const kept = new Set(nextNodes.map((n) => n.id));
      for (const [id, { body, label, halo }] of parts) {
        if (kept.has(id)) continue;
        for (const mesh of [body, halo].filter(Boolean)) {
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
        label.material.map?.dispose();
        label.material.dispose();
        parts.delete(id);
      }
      const nodes = nextNodes.map((next) => {
        const was = byId.get(next.id);
        if (!was) return { ...next };
        const part = parts.get(next.id);
        if (part) {
          if (was.name !== next.name) part.label.text = next.name;
          if (was.color !== next.color) part.body.material.color.set(next.color);
          reshape(part, was, next);
        }
        return Object.assign(was, next);
      });
      byId = new Map(nodes.map((n) => [n.id, n]));
      const before = new Map(links.map((l) => [l.id, l]));
      links = nextLinks
        .filter((l) => byId.has(l.source) && byId.has(l.target) && l.source !== l.target)
        .map((next) => {
          const was = before.get(next.id);
          // Its ends stay the layout's objects; the rest (its label, note, colour, dim, arrow) is the new one's.
          const { source, target, ...rest } = next;
          if (was && idOf(was.source) === source && idOf(was.target) === target) return Object.assign(was, { label: '', note: '', color: undefined, dim: false, arrow: undefined }, rest);
          return { ...next };
        });
      // A later drawing keeps the camera where the user left it, and the focus if its entity is still there.
      setFocus(focused);
      graph.graphData({ nodes, links });
    },

    /** The entity in focus, flown to with its neighbours (its links both ways); null for the whole graph. */
    focus(id) {
      setFocus(id);
      applyFocus();
      touched = true;
      flyTo(viewOf(frameOf(focused ? [...near] : [...byId.keys()])));
    },

    /** The page's colour scheme: the names and links in its colours. */
    setTheme(next) {
      const wanted = next === 'dark' ? 'dark' : 'light';
      if (wanted === theme) return;
      theme = wanted;
      colours = COLOURS[theme];
      for (const { label } of parts.values()) label.color = colours.label;
      applyFocus();
    },

    dispose() {
      cancelAnimationFrame(frame);
      watch.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      controls.dispose();
      graph._destructor?.();
      clearLinkLabels();
      scene.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [o.material].flat().filter(Boolean)) {
          m.map?.dispose();
          m.dispose();
        }
      });
      for (const m of linkMaterials.values()) m.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
