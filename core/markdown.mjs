// Markdown to HTML, a safe subset, for cards and documents: paragraphs, headings, nested and
// task lists, fenced code, quotes, rules, tables, `code`, **bold**, _italic_, ~~struck~~ and
// links. The text is escaped first; links go to http(s) and mailto only, and nothing else of
// the source becomes markup. A fence of the language `mermaid` is marked `pre.kb-mermaid`, which
// the page draws as a diagram (MI-68, web/diagrams.js); elsewhere it stays code.

const esc = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function inline(text) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, code) => `\u0000${codes.push(code) - 1}\u0000`);
  s = esc(s);
  // An image is shown as its link: the page loads nothing from elsewhere.
  s = s.replace(/!?\[([^\]]+)\]\(([^)\s]+)\)/g, (all, label, href) =>
    /^(https?:|mailto:)/i.test(href) ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>` : label,
  );
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/~~(.+?)~~/g, '<del>$1</del>');
  s = s.replace(/(^|[\s(])_([^_]+)_(?=$|[\s).,;:!?])/g, '$1<em>$2</em>');
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=$|[\s).,;:!?])/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${esc(codes[Number(n)])}</code>`);
}

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s*(```|~~~)\s*([\w-]+)?/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const QUOTE = /^\s{0,3}>\s?/;
const TABLE_RULE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

function listHtml(lines) {
  const items = [];
  for (const line of lines) {
    const m = LIST.exec(line);
    if (m) items.push({ indent: m[1].length, ordered: /\d/.test(m[2]), text: m[3] });
    else if (items.length) items[items.length - 1].text += ` ${line.trim()}`;
  }
  let html = '';
  const stack = [];
  for (const item of items) {
    const top = stack[stack.length - 1];
    if (!top || item.indent > top.indent) {
      const tag = item.ordered ? 'ol' : 'ul';
      stack.push({ indent: item.indent, tag });
      html += `<${tag}>`;
    } else {
      while (stack.length > 1 && item.indent < stack[stack.length - 1].indent) {
        html += `</li></${stack.pop().tag}>`;
      }
      html += '</li>';
    }
    const box = /^\[( |x|X)\]\s+/.exec(item.text);
    const text = box ? item.text.slice(box[0].length) : item.text;
    html += `<li>${box ? `<span class="box">${box[1] === ' ' ? '☐' : '☑'}</span> ` : ''}${inline(text)}`;
  }
  while (stack.length) html += `</li></${stack.pop().tag}>`;
  return html;
}

const cells = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));

function tableHtml(head, rule, rows) {
  const align = cells(rule).map((c) => (c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''));
  const cell = (tag, text, i) => `<${tag}${align[i] ? ` class="align-${align[i]}"` : ''}>${inline(text)}</${tag}>`;
  const width = cells(head).length;
  const row = (line, tag) => {
    const values = cells(line);
    return `<tr>${Array.from({ length: width }, (_, i) => cell(tag, values[i] ?? '', i)).join('')}</tr>`;
  };
  return `<table><thead>${row(head, 'th')}</thead><tbody>${rows.map((r) => row(r, 'td')).join('')}</tbody></table>`;
}

/**
 * The HTML of `src`. headingOffset lowers the headings: a card's `#` is a small heading under
 * its title (2), a document's is the page's own (0).
 */
export function markdown(src, { headingOffset = 0 } = {}) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  const blank = (l) => /^\s*$/.test(l);
  const table = (at) => lines[at]?.includes('|') && TABLE_RULE.test(lines[at + 1] ?? '') && lines[at + 1].includes('-');
  const starts = (at) => {
    const l = lines[at];
    return blank(l) || FENCE.test(l) || HEADING.test(l) || RULE.test(l) || QUOTE.test(l) || LIST.test(l) || table(at);
  };
  while (i < lines.length) {
    const line = lines[i];
    if (blank(line)) {
      i += 1;
    } else if (FENCE.test(line)) {
      const [, mark, lang] = FENCE.exec(line);
      const code = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(mark)) code.push(lines[i++]);
      i += 1;
      out.push(`<pre${lang?.toLowerCase() === 'mermaid' ? ' class="kb-mermaid"' : ''}><code>${esc(code.join('\n'))}</code></pre>`);
    } else if (HEADING.test(line)) {
      const m = HEADING.exec(line);
      const level = Math.min(m[1].length + headingOffset, 6);
      out.push(`<h${level}>${inline(m[2])}</h${level}>`);
      i += 1;
    } else if (RULE.test(line)) {
      out.push('<hr>');
      i += 1;
    } else if (QUOTE.test(line)) {
      const quoted = [];
      while (i < lines.length && !blank(lines[i]) && (QUOTE.test(lines[i]) || !starts(i))) quoted.push(lines[i++].replace(QUOTE, ''));
      out.push(`<blockquote>${markdown(quoted.join('\n'), { headingOffset })}</blockquote>`);
    } else if (table(i)) {
      const head = lines[i];
      const rule = lines[i + 1];
      i += 2;
      const rows = [];
      while (i < lines.length && !blank(lines[i]) && lines[i].includes('|')) rows.push(lines[i++]);
      out.push(tableHtml(head, rule, rows));
    } else if (LIST.test(line)) {
      const block = [];
      while (i < lines.length && (LIST.test(lines[i]) || /^\s+\S/.test(lines[i]))) block.push(lines[i++]);
      out.push(listHtml(block));
    } else {
      const para = [];
      while (i < lines.length && !starts(i)) para.push(lines[i++].trim());
      out.push(`<p>${inline(para.join(' '))}</p>`);
    }
  }
  return out.join('');
}
