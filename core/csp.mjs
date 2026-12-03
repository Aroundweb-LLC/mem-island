// The Content-Security-Policy of /diagram (MI-68): the hidden page the board's page draws its
// Mermaid diagrams in. Mermaid sets styles inline as it measures and draws, which the board's own
// policy refuses; this page alone allows inline styles, and nothing more: its scripts are the
// page's own files, it loads nothing else, and only the board's page frames it. The board's
// policy allows it as a frame (frame-src 'self') and the picture comes back as an SVG image.
export const DIAGRAM_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; " +
  "base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
