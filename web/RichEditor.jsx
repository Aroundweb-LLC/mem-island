// A document written as it shows: Mantine's RichTextEditor on Tiptap, read from and saved as
// Markdown (@tiptap/markdown). Tiptap adds no <style> of its own (injectCSS off: the page's
// Content-Security-Policy refuses one); its few rules are in app.css. Its Markdown control shows
// the text as Markdown to write in as it is, and Markdown pasted as plain text is read as
// Markdown (MI-69).
import '@mantine/tiptap/styles.layer.css';
import { Textarea } from '@mantine/core';
import { RichTextEditor } from '@mantine/tiptap';
import { IconMarkdown } from '@tabler/icons-react';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import { Markdown } from '@tiptap/markdown';
import { useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useRef, useState } from 'react';

/** One blank line between blocks, and one newline at the end; fenced code is left as it is. */
export function tidy(md) {
  const out = [];
  let fence = null;
  for (const line of md.split('\n')) {
    const mark = /^\s*(```|~~~)/.exec(line)?.[1];
    if (mark && (!fence || fence === mark)) fence = fence ? null : mark;
    if (!fence && !mark && line.trim() === '' && out.length && out[out.length - 1].trim() === '') continue;
    out.push(line);
  }
  return `${out.join('\n').replace(/^\n+/, '').trimEnd()}\n`;
}

/**
 * Whether plain text reads as Markdown: a fence, a heading, a list, a quote, a table, or a bold
 * word or a link in it.
 */
export const looksLikeMarkdown = (text) =>
  /^\s{0,3}(```|~~~|#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s?|\|)/m.test(text) || /\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\)/.test(text);

/**
 * `value` is the Markdown shown; each change the person makes comes back as Markdown through
 * `onChange`. The text is written again in Markdown's own way only once it is changed here:
 * opening a document changes nothing in it. `compact` is the card's: fewer controls, a toolbar
 * that does not stick, and no link controls (their popover would take the focus away).
 */
export function RichEditor({ value, onChange, onSave, autofocus = false, compact = false }) {
  const emitted = useRef(value);
  const calls = useRef({ onChange, onSave });
  calls.current = { onChange, onSave };
  // Written as Markdown, as it is (MI-69): the editor shows it again, read anew, when it is left.
  const [source, setSource] = useState(false);
  const [written, setWritten] = useState('');
  const self = useRef(null);
  const editor = useEditor({
    extensions: [
      // Underline has no Markdown.
      StarterKit.configure({ underline: false, link: { openOnClick: false, autolink: true, defaultProtocol: 'https' } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false } }),
      Markdown,
    ],
    content: value,
    contentType: 'markdown',
    injectCSS: false,
    autofocus: autofocus ? 'end' : false,
    onUpdate: ({ editor: e }) => {
      emitted.current = tidy(e.getMarkdown());
      calls.current.onChange(emitted.current);
    },
    editorProps: {
      // Markdown pasted as plain text (from a chat, a terminal, an editor) is read as Markdown: a
      // fence becomes a code block of its language. A page's HTML says more, unless the text holds
      // a fence; in a code block a paste stays text.
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData('text/plain');
        if (!text || !looksLikeMarkdown(text) || view.state.selection.$from.parent.type.spec.code) return false;
        if (event.clipboardData.getData('text/html') && !/^\s{0,3}(```|~~~)/m.test(text)) return false;
        event.preventDefault();
        self.current?.commands.insertContent(text, { contentType: 'markdown' });
        return true;
      },
      handleKeyDown: (_view, event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          calls.current.onSave();
          return true;
        }
        return false;
      },
    },
  });

  self.current = editor;

  // A version read again (changed elsewhere, or theirs kept) takes the place of what shows.
  useEffect(() => {
    if (!editor || value === emitted.current) return;
    emitted.current = value;
    editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
    setWritten(value);
  }, [editor, value]);

  const toggle = () => {
    if (source) editor?.commands.setContent(emitted.current, { contentType: 'markdown', emitUpdate: false });
    else setWritten(emitted.current);
    setSource(!source);
  };
  const markdownControl = (
    <RichTextEditor.ControlsGroup>
      <RichTextEditor.Control onClick={toggle} active={source} aria-label="Markdown: write it as text" title="Markdown: write it as text">
        <IconMarkdown size={16} stroke={1.5} />
      </RichTextEditor.Control>
    </RichTextEditor.ControlsGroup>
  );
  // The Markdown itself, written as it is; the rich text stays in the page, hidden, until it is back.
  const sourceArea = source && (
    <Textarea
      className="kb-rte-source"
      aria-label="Markdown"
      autosize
      minRows={compact ? 6 : 16}
      autoFocus
      spellCheck={false}
      value={written}
      onChange={(e) => {
        emitted.current = e.currentTarget.value;
        setWritten(emitted.current);
        calls.current.onChange(emitted.current);
      }}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          calls.current.onSave();
        }
      }}
    />
  );
  const content = (
    <>
      {sourceArea}
      <RichTextEditor.Content className={source ? 'kb-rte-hidden' : undefined} />
    </>
  );

  if (compact) {
    return (
      <RichTextEditor editor={editor} className="kb-rte kb-rte-compact">
        <RichTextEditor.Toolbar>
          {!source && (
            <>
              <RichTextEditor.ControlsGroup>
                <RichTextEditor.H3 />
                <RichTextEditor.Bold />
                <RichTextEditor.Italic />
                <RichTextEditor.Strikethrough />
                <RichTextEditor.Code />
              </RichTextEditor.ControlsGroup>
              <RichTextEditor.ControlsGroup>
                <RichTextEditor.BulletList />
                <RichTextEditor.OrderedList />
                <RichTextEditor.TaskList />
                <RichTextEditor.CodeBlock />
              </RichTextEditor.ControlsGroup>
              <RichTextEditor.ControlsGroup>
                <RichTextEditor.Undo />
                <RichTextEditor.Redo />
              </RichTextEditor.ControlsGroup>
            </>
          )}
          {markdownControl}
        </RichTextEditor.Toolbar>
        {content}
      </RichTextEditor>
    );
  }

  return (
    <RichTextEditor editor={editor} className="kb-rte">
      {/* Under the page's head bar, which stays in sight too (MI-69, web/sticky.js). */}
      <RichTextEditor.Toolbar sticky stickyOffset="calc(var(--kb-header) + var(--kb-page-head, 0px))">
        {!source && (
          <>
            <RichTextEditor.ControlsGroup>
              <RichTextEditor.H1 />
              <RichTextEditor.H2 />
              <RichTextEditor.H3 />
            </RichTextEditor.ControlsGroup>
            <RichTextEditor.ControlsGroup>
              <RichTextEditor.Bold />
              <RichTextEditor.Italic />
              <RichTextEditor.Strikethrough />
              <RichTextEditor.Code />
              <RichTextEditor.ClearFormatting />
            </RichTextEditor.ControlsGroup>
            <RichTextEditor.ControlsGroup>
              <RichTextEditor.BulletList />
              <RichTextEditor.OrderedList />
              <RichTextEditor.TaskList />
              <RichTextEditor.Blockquote />
              <RichTextEditor.CodeBlock />
              <RichTextEditor.Hr />
            </RichTextEditor.ControlsGroup>
            <RichTextEditor.ControlsGroup>
              <RichTextEditor.Link />
              <RichTextEditor.Unlink />
            </RichTextEditor.ControlsGroup>
            <RichTextEditor.ControlsGroup>
              <RichTextEditor.TableInsert />
              <RichTextEditor.TableRowAfter />
              <RichTextEditor.TableColumnAfter />
              <RichTextEditor.TableRowDelete />
              <RichTextEditor.TableColumnDelete />
              <RichTextEditor.TableDelete />
            </RichTextEditor.ControlsGroup>
            <RichTextEditor.ControlsGroup>
              <RichTextEditor.Undo />
              <RichTextEditor.Redo />
            </RichTextEditor.ControlsGroup>
          </>
        )}
        {markdownControl}
      </RichTextEditor.Toolbar>
      {content}
    </RichTextEditor>
  );
}
