// What test/page.test.mjs draws: the page as main.jsx draws it, but without boot() (the test
// sets the page's state itself) and with every error React meets kept for the test to see.
import { createTheme, DEFAULT_THEME, Drawer, MantineProvider, Modal } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../web/App.jsx';
import * as legacy from '../web/legacy.js';
import { Recover } from '../web/Recover.jsx';
import * as version from '../web/version.js';

export { legacy, version };
// Where the Graph tab of Entities gets its 3D scene (MI-142): jsdom draws no WebGL, so a test puts its own.
export { graphScene } from '../web/graph-scene.js';
export const errors = [];

const theme = createTheme({
  // "primary" is the account's theme colour (its variables in app.css): what should follow the
  // theme takes it, where Mantine's own primary colour would resolve to blue.
  colors: { primary: DEFAULT_THEME.colors.blue },
  components: {
    Modal: Modal.extend({ defaultProps: { lockScroll: false } }),
    Drawer: Drawer.extend({ defaultProps: { lockScroll: false } }),
  },
});

export async function mount() {
  const root = createRoot(document.getElementById('root'), {
    onUncaughtError: (err) => errors.push(err),
    onCaughtError: (err) => errors.push(err),
  });
  await act(async () => {
    root.render(
      <MantineProvider theme={theme} defaultColorScheme="light" withCssVariables={false} withGlobalClasses={false}>
        <Notifications />
        <App />
      </MantineProvider>,
    );
  });
  return root;
}

/**
 * Draws, apart from the page, a part that throws `error` as it draws, inside the boundary the
 * page puts around its views (MI-161): what shows in its place.
 */
export async function drawBroken(error, props = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host, { onUncaughtError: (err) => errors.push(err), onCaughtError: () => {} });
  const Broken = () => {
    throw error;
  };
  await act(async () => {
    root.render(
      <MantineProvider theme={theme} defaultColorScheme="light" withCssVariables={false} withGlobalClasses={false}>
        <Recover {...props}>
          <Broken />
        </Recover>
      </MantineProvider>,
    );
  });
  return {
    text: () => host.textContent,
    async remove() {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

/** Changes the page's state (or address) and lets React draw it. */
export async function step(change) {
  await act(async () => {
    await change();
    legacy.render();
  });
}
