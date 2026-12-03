-- A summary in a project's memory (cloud/summary.mjs): a document of the folder Memory that a model
-- wrote from another document or an ADR, at a person's word on the page. It names its source and
-- the source's `updated` when it was written, so that the page and agents see it fall behind once
-- the source changes, and the model that wrote it: { "kind": "document" | "adr", "id": "<the
-- document's id, or the ADR's number>", "updated": "…", "model": "…", "at": "…" }. One summary
-- for each source: summarizing it again replaces its text.
alter table app.documents add column summary_of jsonb
  constraint documents_summary_of check (summary_of is null or (jsonb_typeof(summary_of) = 'object' and octet_length(summary_of::text) <= 2000));
create unique index documents_summary_of on app.documents (project_id, (summary_of ->> 'kind'), (summary_of ->> 'id'))
  where deleted_at is null and summary_of is not null;
