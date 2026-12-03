-- AI use per workspace and month (ADR-3, MI-29): what a workspace costs is its activity, above all the
-- models Mem-Island calls for it. Each call counts against the workspace and month (UTC) it is for, by
-- kind: Jev (Related, the memory's assistant, the links of the same findings), the summaries' model,
-- and the embeddings through Neon's AI Gateway. Calls, and tokens where the provider gives them; never
-- the text. The Function writes it as the owner (cloud/meter.mjs); the operator's console reads it
-- (MI-33). No limit: the trials' numbers decide whether a fair-use one is needed.
create table app.ai_use (
  tenant_id uuid not null references app.tenants on delete cascade,
  month date not null check (month = date_trunc('month', month)::date),
  kind text not null check (kind in ('jev', 'summary', 'embedding')),
  calls bigint not null default 0 check (calls >= 0),
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  primary key (tenant_id, month, kind)
);
-- The owner's alone: no policy lets the API read or write it.
alter table app.ai_use enable row level security;
