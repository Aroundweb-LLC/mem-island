// A skill as the Agent Skills format has it (ADR-9, MI-115): a SKILL.md, its frontmatter's `name` and
// `description` (when to take it) above its steps in Markdown, and the files beside it, which its
// text names by their paths. Mem-Island reads one in (the page, into a new skill its owner checks
// before it is made) and writes one out (GET /api/projects/<id>/skills/<key>/export, with the
// skill's documents under references/). What the format has and a skill does not (`license`,
// `allowed-tools`, `metadata`, scripts and other files) is left out, and said so.

/** A link's path as it was before encodeURI, or as it is when it cannot be read so. */
const decoded = (path) => {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};

/** The frontmatter fields a skill takes; any other is left out on import. */
const KEPT = ['name', 'description'];

/** A value of the frontmatter, unquoted: 'single', "double" (with its escapes), or as it is. */
function scalar(raw) {
  const text = raw.trim();
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replace(/''/g, "'");
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    try {
      return JSON.parse(text);
    } catch {
      return text.slice(1, -1);
    }
  }
  return text;
}

/**
 * A SKILL.md read: `{ name, description, body, references, dropped }`: `references` the paths of the
 * documents an export of Mem-Island's named in its last section (taken off the steps), `dropped` the
 * frontmatter fields it had that a skill does not take; null when it has no frontmatter. The frontmatter is read as YAML's
 * simple shapes: `key: value`, quoted values, and a block (`key: |` or `key: >`) of indented lines.
 */
export function parseSkillMd(text) {
  const found = /^﻿?---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)([\s\S]*)$/.exec(String(text ?? '').replace(/\r\n?/g, '\n'));
  if (!found) return null;
  const head = {};
  const lines = found[1].split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Za-z][\w-]*):(.*)$/.exec(lines[i]);
    if (!m) continue;
    const [, key, rest] = m;
    const block = /^\s*([|>])[+-]?\s*$/.exec(rest);
    if (block) {
      const taken = [];
      while (i + 1 < lines.length && (/^\s/.test(lines[i + 1]) || lines[i + 1] === '')) taken.push(lines[++i]);
      const indent = Math.min(...taken.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length), Infinity);
      const body = taken.map((l) => l.slice(Number.isFinite(indent) ? indent : 0));
      head[key] = (block[1] === '|' ? body.join('\n') : body.join('\n').replace(/([^\n])\n(?!\n)/g, '$1 ')).trim();
    } else if (rest.trim() === '') {
      // A map or a list under it (metadata:, allowed-tools:): its indented lines go with it.
      while (i + 1 < lines.length && /^\s/.test(lines[i + 1])) i++;
      head[key] = '';
    } else {
      head[key] = scalar(rest);
    }
  }
  // The section skillMd adds for the documents (below), taken off again: they come as files.
  let body = found[2].replace(/^\n+/, '');
  const refs = /\n*## Documents\n\nRead these when the steps need them:\n\n((?:- \[[^\]\n]*\]\(references\/[^)\n]+\)\n?)+)$/.exec(body);
  const references = refs ? [...refs[1].matchAll(/\]\((references\/[^)\n]+)\)/g)].map((m) => decoded(m[1])) : [];
  if (refs) body = body.slice(0, refs.index);
  return {
    name: String(head.name ?? '')
      .trim()
      .toLowerCase(),
    description: String(head.description ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
    body: body.replace(/\s+$/, ''),
    references,
    dropped: Object.keys(head).filter((k) => !KEPT.includes(k)),
  };
}

/** A frontmatter value, quoted when YAML would read it otherwise. */
function yamlValue(value) {
  const text = String(value ?? '');
  return /^[\w(][^:#\n]*$/.test(text) && !/^(true|false|null|yes|no|on|off|~|[-+]?\d)/i.test(text) && text === text.trim() ? text : JSON.stringify(text);
}

/**
 * A skill as a SKILL.md: its name and description as frontmatter, its steps, and, when it carries
 * documents, a last section that names each by its path beside it (`files`: `{ name, path }`).
 */
export function skillMd(skill, files = []) {
  const head = `---\nname: ${yamlValue(skill.name)}\ndescription: ${yamlValue(skill.description ?? '')}\n---\n\n`;
  const body = String(skill.body ?? '').replace(/\s+$/, '');
  const refs = files.length ? `\n\n## Documents\n\nRead these when the steps need them:\n\n${files.map((f) => `- [${f.name}](${encodeURI(f.path)})`).join('\n')}` : '';
  return `${head}${body}${refs}\n`;
}

/** A document's file name under references/: its name, without what a path cannot hold, as Markdown. */
export const referenceName = (name) =>
  `${
    String(name)
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
      .replace(/^\.+/, '')
      .trim() || 'document'
  }.md`;
