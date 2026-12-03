-- A document's description (MI-151, ADR-28): one line that says what the document holds, which the
-- memory's index of documents gives beside its name instead of its first line (usually a heading).
-- It is an index label, not the document's text: a change of it alone makes no version of the
-- document (034_document_revisions.sql keeps name, text, folder, source and deletion).

alter table app.documents add column description text not null default '' check (char_length(description) <= 300);
