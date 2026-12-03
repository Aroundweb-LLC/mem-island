// The board's page, in Mantine; web/legacy.js keeps its state, the API and the vault's cryptography.
import '@mantine/core/styles.layer.css';
import '@mantine/dates/styles.layer.css';
import '@mantine/notifications/styles.layer.css';
import '@mantine/schedule/styles.layer.css';
import '@mantine/spotlight/styles.layer.css';
import 'mantine-datatable/styles.layer.css';
import './app.css';
import { createTheme, DEFAULT_THEME, Drawer, MantineProvider, Modal } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { createRoot } from 'react-dom/client';
import { App } from './App.jsx';
import { followDiagrams } from './diagrams.js';
import { boot } from './legacy.js';

// Mantine adds no <style> of its own, which the page's Content-Security-Policy would refuse:
// its variables are in its stylesheet, and the few this theme changes are in app.css. Nor do
// its dialogs: locking the page's scrolling behind them would add one.
const theme = createTheme({
  // "primary" is the account's theme colour (its variables in app.css): what should follow the
  // theme takes it, where Mantine's own primary colour would resolve to blue.
  colors: { primary: DEFAULT_THEME.colors.blue },
  components: {
    Modal: Modal.extend({ defaultProps: { lockScroll: false } }),
    Drawer: Drawer.extend({ defaultProps: { lockScroll: false } }),
  },
});

createRoot(document.getElementById('root')).render(
  <MantineProvider theme={theme} defaultColorScheme="auto" withCssVariables={false} withGlobalClasses={false}>
    <Notifications position="bottom-center" />
    <App />
  </MantineProvider>,
);

boot();
followDiagrams();
