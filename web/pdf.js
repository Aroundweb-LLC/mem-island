// A document as a PDF, made in the browser: its Markdown shown as the page shows it (markdown.js),
// then written by pdfmake in its own Roboto, Greek and all, as text one can select. It loads the
// first time one is asked for.
import { markdown } from './markdown.js';

/** The PDF of a document (pdfmake's: .download(), .getBuffer()). */
export async function pdfFor(name, body) {
  const [{ default: pdfMake }, { default: fonts }, { default: htmlToPdfmake }] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts'),
    import('html-to-pdfmake'),
  ]);
  pdfMake.addVirtualFileSystem(fonts);
  // Roboto has no ☐ ☑: a task's box as [ ] and [x].
  const html = markdown(body ?? '')
    .replace(/<span class="box">☐<\/span>/g, '[ ]')
    .replace(/<span class="box">☑<\/span>/g, '[x]');
  const content = htmlToPdfmake(html, {
    defaultStyles: {
      h1: { fontSize: 20, bold: true, marginBottom: 6 },
      h2: { fontSize: 16, bold: true, marginTop: 6, marginBottom: 4 },
      h3: { fontSize: 13, bold: true, marginTop: 4, marginBottom: 3 },
      h4: { fontSize: 12, bold: true, marginBottom: 2 },
      h5: { fontSize: 11, bold: true, marginBottom: 2 },
      h6: { fontSize: 11, bold: true, marginBottom: 2 },
      p: { margin: [0, 3, 0, 7] },
      a: { color: '#1c7ed6', decoration: 'underline' },
      code: { background: '#f1f3f5' },
      pre: { margin: [0, 4, 0, 8] },
      th: { bold: true, fillColor: '#f1f3f5' },
    },
  });
  // Its name on top, unless its text starts with a heading of its own.
  const titled = /^\s*#\s/.test(body ?? '');
  return pdfMake.createPdf({
    info: { title: name },
    pageMargins: [48, 48, 48, 56],
    defaultStyle: { font: 'Roboto', fontSize: 10.5, lineHeight: 1.25 },
    content: titled ? content : [{ text: name, fontSize: 20, bold: true, marginBottom: 10 }, content],
    footer: (page, pages) => ({ text: `${page} / ${pages}`, alignment: 'center', fontSize: 8, color: '#868e96', marginTop: 20 }),
  });
}

/** Downloads a document as `<name>.pdf`. */
export async function downloadPdf(name, body) {
  await (await pdfFor(name, body)).download(`${name}.pdf`);
}
