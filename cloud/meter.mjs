// AI use per workspace and month (ADR-3, MI-29, 043_ai_use.sql): the model clients (cloud/jev.mjs,
// cloud/summary.mjs, cloud/embed.mjs) count each call they make for a workspace here, by kind, with
// the tokens the provider gave. Never the text. A failure to count loses the count, not the call.
const KINDS = ['jev', 'summary', 'embedding'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const count = (n) => (Number.isSafeInteger(n) && n > 0 ? n : 0);

export function createMeter(db, { log = () => {} } = {}) {
  return {
    /** Adds `calls` and their tokens to the workspace's month (UTC) of `kind`. */
    async count(tenant, kind, { calls = 1, inputTokens = 0, outputTokens = 0 } = {}) {
      if (!UUID.test(tenant ?? '') || !KINDS.includes(kind)) {
        log(`meter: a ${kind} call without its workspace`);
        return;
      }
      try {
        await db.asOwner((c) =>
          c.query(
            `insert into app.ai_use (tenant_id, month, kind, calls, input_tokens, output_tokens)
             values ($1, date_trunc('month', now() at time zone 'UTC')::date, $2, $3, $4, $5)
             on conflict (tenant_id, month, kind) do update set calls = ai_use.calls + excluded.calls,
               input_tokens = ai_use.input_tokens + excluded.input_tokens, output_tokens = ai_use.output_tokens + excluded.output_tokens`,
            [tenant, kind, count(calls), count(inputTokens), count(outputTokens)],
          ),
        );
      } catch (err) {
        log(`meter: ${err.code ?? ''} ${err.message}`);
      }
    },
  };
}
