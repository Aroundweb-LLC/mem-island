// Before the page draws: Mantine's light or dark, as chosen in the page (Mantine keeps the
// choice in localStorage) or else as the system has it, and the account's colours (its theme).
// Without it the page shows light, or ocean, for a moment.
(() => {
  let chosen = null;
  try {
    chosen = localStorage.getItem('mantine-color-scheme-value');
  } catch {
    // Storage refused: the system's.
  }
  const dark = chosen === 'dark' || (chosen !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-mantine-color-scheme', dark ? 'dark' : 'light');
  // The account's colours as this browser last saw them; the session brings them again.
  try {
    const theme = localStorage.getItem('mem-island-theme');
    if (theme && /^[a-z]{1,20}$/.test(theme)) document.documentElement.setAttribute('data-kb-theme', theme);
  } catch {
    // Storage refused: ocean until the session says.
  }
})();
