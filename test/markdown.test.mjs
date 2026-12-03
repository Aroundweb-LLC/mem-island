// The board's Markdown (core/markdown.mjs): what a fence becomes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { DIAGRAM_CSP } from '../core/csp.mjs';
import { markdown } from '../core/markdown.mjs';

describe('the Markdown (core/markdown.mjs)', () => {
  test('marks a mermaid fence for the page to draw, its source escaped; other fences stay plain code (MI-68)', () => {
    const html = markdown('```mermaid\nflowchart TD\n  A["<b>x</b>"] --> B\n```\n\n```js\nx < 1\n```\n\n~~~ Mermaid\npie\n~~~');
    assert.equal(
      html,
      '<pre class="kb-mermaid"><code>flowchart TD\n  A[&quot;&lt;b&gt;x&lt;/b&gt;&quot;] --&gt; B</code></pre><pre><code>x &lt; 1</code></pre><pre class="kb-mermaid"><code>pie</code></pre>',
    );
  });

  test('the board’s policy frames /diagram alone, which allows inline styles and no other script (MI-68)', () => {
    const board = /Content-Security-Policy: (.+)/.exec(readFileSync(new URL('../public/_headers', import.meta.url), 'utf8'))[1];
    assert.match(board, /frame-src 'self'/);
    assert.doesNotMatch(board, /unsafe-inline/);
    assert.match(DIAGRAM_CSP, /style-src 'self' 'unsafe-inline'/);
    assert.match(DIAGRAM_CSP, /script-src 'self';/);
    assert.match(DIAGRAM_CSP, /frame-ancestors 'self'/);
    assert.doesNotMatch(DIAGRAM_CSP, /connect-src/);
  });
});
