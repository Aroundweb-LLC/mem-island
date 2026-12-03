// A line diff of two texts: how the Memory page shows a change of the memory (web/MemoryView.jsx),
// and how many lines the API says it added and removed (cloud/store.mjs).

// Past this many cells (lines of the one × lines of the other, once their common start and end are
// set aside), the lines between are taken as removed and added, not matched one by one.
const CELLS = 2_000_000;

const lines = (text) => (text ? String(text).split('\n') : []);

/** The lines of `a` and `b` in order, each kept, removed or added: [{ op: ' ' | '-' | '+', text }]. */
export function lineDiff(a, b) {
  const x = lines(a);
  const y = lines(b);
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start += 1;
  let endX = x.length;
  let endY = y.length;
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) {
    endX -= 1;
    endY -= 1;
  }
  const same = (text) => ({ op: ' ', text });
  const removed = (text) => ({ op: '-', text });
  const added = (text) => ({ op: '+', text });
  const mx = x.slice(start, endX);
  const my = y.slice(start, endY);
  let middle;
  if (mx.length * my.length > CELLS) middle = [...mx.map(removed), ...my.map(added)];
  else {
    // The longest common run of lines from each pair of places on: the matches, in order.
    const w = my.length + 1;
    const run = new Uint32Array((mx.length + 1) * w);
    for (let i = mx.length - 1; i >= 0; i -= 1) {
      for (let j = my.length - 1; j >= 0; j -= 1) {
        run[i * w + j] = mx[i] === my[j] ? run[(i + 1) * w + j + 1] + 1 : Math.max(run[(i + 1) * w + j], run[i * w + j + 1]);
      }
    }
    middle = [];
    let i = 0;
    let j = 0;
    while (i < mx.length && j < my.length) {
      if (mx[i] === my[j]) {
        middle.push(same(mx[i]));
        i += 1;
        j += 1;
      } else if (run[(i + 1) * w + j] >= run[i * w + j + 1]) {
        middle.push(removed(mx[i]));
        i += 1;
      } else {
        middle.push(added(my[j]));
        j += 1;
      }
    }
    for (; i < mx.length; i += 1) middle.push(removed(mx[i]));
    for (; j < my.length; j += 1) middle.push(added(my[j]));
  }
  return [...x.slice(0, start).map(same), ...middle, ...x.slice(endX).map(same)];
}

/** How many lines `b` adds to `a`, and removes from it. */
export function diffCount(a, b) {
  const diff = lineDiff(a, b);
  return { added: diff.filter((d) => d.op === '+').length, removed: diff.filter((d) => d.op === '-').length };
}
