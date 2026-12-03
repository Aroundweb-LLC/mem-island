// A page's tabs on a phone (MI-137): web/app.css keeps them on one line, scrolling sideways, and
// this brings the active one into view, so that a page opened on its fifth tab shows it.

/** Scrolls each horizontal tabs list under `root` so that its active tab shows whole. */
export function revealActiveTabs(root = document) {
  for (const list of root.querySelectorAll('.mantine-Tabs-root:not([data-orientation="vertical"]) > .mantine-Tabs-list')) {
    if (list.scrollWidth <= list.clientWidth) continue;
    const tab = list.querySelector('.mantine-Tabs-tab[data-active]');
    if (!tab) continue;
    const start = tab.offsetLeft - list.offsetLeft;
    const end = start + tab.offsetWidth;
    if (start < list.scrollLeft) list.scrollLeft = Math.max(0, start - 16);
    else if (end > list.scrollLeft + list.clientWidth) list.scrollLeft = end - list.clientWidth + 16;
  }
}
