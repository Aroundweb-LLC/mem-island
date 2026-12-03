// Mem-Island's own skill templates: steps a project's owner may take a copy of, on the page, and
// then make its own (an account keeps its own templates in app.skill_templates, migrations 024 and
// 062). A copy starts off; a change here leaves the copies as they are. Each must pass skillInput
// (core/board.mjs), as test/board.test.mjs checks.

export const SKILL_TEMPLATES = [
  {
    name: 'security-review',
    description: 'A security pass on every review: injection, secrets, access, dependencies.',
    extends: 'review',
    body: `## Security

Go through the change for each of these, and record every finding on the review with its severity, the file and line, and how it can be exploited:

- **Input that reaches a query, a command, a path or a page**: SQL or shell built from strings, a path from a request, HTML from user text, a URL fetched on a user's word.
- **Secrets**: a key, token or password in the code, a test, a log line or an error message; one sent to the page.
- **Access**: every new route, tool or query checks who asks and what they may see or change; a check on the page only is no check.
- **Sessions and tokens**: how long they live, how they are compared (in constant time), and what a read-only one can still change.
- **Dependencies**: a new one or a new major version: who maintains it, what it runs when installed, and its known advisories.
- **Defaults**: what a missing setting or an empty value lets through.

Raise only what the change brings or touches; an old weakness it leaves alone goes in a card of its own. A finding that cannot be shown from the code is a question, not a finding: ask it in the review's summary.`,
  },
  {
    name: 'release',
    description: 'Cut a release: what is done, the checks, the notes, the tag and the deploy.',
    extends: '',
    body: `Ask the person you work with which release this is, and whether to tag, publish and deploy it, before you do any of those: they are seen outside.

1. Read the board: the cards done since the last release (\`release_notes\`), and the ones in Doing or Waiting that the release would leave out. Say which those are.
2. Check that the main branch is clean and up to date, and that its CI passes.
3. Run the checks of the repository as its README or AGENTS.md says (tests, build, lint), and stop at the first one that fails.
4. Bring what ships with the code up to date: the version, the CHANGELOG if the repository keeps one, the docs a change made stale.
5. Write the release notes from the done cards, grouped as the project's notes are, and show them before they go anywhere.
6. Once the person says so: tag, publish and deploy as the repository's docs say, then check that the new version is the one running.
7. Comment on the cards that shipped with the release they are in.`,
  },
  {
    name: 'dependency-upgrade',
    description: 'Bring the dependencies up to date, one risk at a time.',
    extends: '',
    body: `1. List what is out of date, with the package manager the repository uses, and its known advisories.
2. Sort it: security fixes first, then patch and minor versions, then major ones.
3. Take the patch and minor versions together; run the tests and the build. If one breaks, find which and leave it for its own step.
4. Take each major version on its own: read its changelog or migration guide, change the code it needs, run the tests and the build.
5. Keep the lock file in the same commit as the change of the manifest, and nothing else in it.
6. A major version that needs more than a small change goes in a card of its own (\`create_card\`), with what its guide asks for.
7. Report what was upgraded, what was left and why, and anything the release notes should say.`,
  },
  {
    name: 'db-migration',
    description: 'A schema change: a new migration, tried on a copy, then production when asked.',
    extends: '',
    body: `1. Read the repository's migrations and how they are applied (its README or AGENTS.md). A migration that ran anywhere is never edited: the change is a new one.
2. Write the new migration so that it can run on the data that is there: a new column needs a default or a backfill, a new constraint holds for every row already in the table.
3. Keep what guards the data: row-level security, grants, triggers and checks for every new table or column.
4. Think of the code that runs during the deploy: the old code must still work against the new schema, or say why it need not.
5. Apply it to a development or test database first and run the tests that need one.
6. Say what applying it to production does (locks, time, data rewritten) and how it is undone, and apply it there only when the person you work with says so.
7. Record on the card which databases have it.`,
  },
];
