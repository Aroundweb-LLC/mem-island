-- The search by meaning covers entities (ADR-7 point 8, MI-88): an entity's embedding, by its id,
-- beside those of the cards, documents and ADRs (040_embeddings.sql). The cron writes it where a
-- project's owners turned the search by meaning on and do not keep Entities from agents.
alter table app.embeddings drop constraint embeddings_kind_check;
alter table app.embeddings add constraint embeddings_kind_check check (kind in ('card', 'document', 'adr', 'entity'));
