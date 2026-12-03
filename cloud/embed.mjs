// Embeddings for the search by meaning (MI-23, the memory's assistant's `meaning`): a text as a
// vector, so that a question finds what means the same in other words or in another language.
// From a provider of OpenAI's embeddings API, <url>/v1/embeddings, with its key: EMBED_URL and
// EMBED_KEY (MI-58; Cloudflare Workers AI). The model is Qwen3-Embedding-0.6B (multilingual and
// unit-normalized), the one the vectors made on Neon came from, so those still answer; EMBED_MODEL
// is the provider's name for it (qwen3-embedding-0-6b unless set). It gives DIMENSIONS numbers.
import { HttpError } from '../core/board.mjs';

export const MODEL = 'qwen3-embedding-0-6b';
export const DIMENSIONS = 1024;
// The texts one request takes at most (the gateway takes 150), and how long one may be.
const BATCH = 64;
const TEXT_MAX = 8000;
// What a question is, for a model that reads an instruction with it (Qwen3's embeddings do).
const QUERY = 'Instruct: Given a question about a project, find its cards, documents, decisions and entities that answer it\nQuery: ';

/**
 * An embedder, or null without a provider; `meter` counts its calls against the workspace each is
 * for (cloud/meter.mjs, MI-29). `fetch` is the tests'.
 */
export function createEmbedder({ url, key, model, meter = null, fetch = globalThis.fetch } = {}) {
  if (!url || !key) return null;
  const endpoint = `${String(url).replace(/\/+$/, '')}/v1/embeddings`;
  const modelId = model || MODEL;

  async function post(input, tenant) {
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelId, input, encoding_format: 'float' }),
      });
    } catch {
      throw new HttpError(502, 'embeddings_unreachable');
    }
    if (!res.ok) throw new HttpError(502, 'embeddings_failed', { status: res.status });
    const body = await res.json();
    await meter?.count(tenant, 'embedding', { inputTokens: Number(body?.usage?.prompt_tokens) || 0 });
    const vectors = [...(body?.data ?? [])].sort((a, b) => a.index - b.index).map((d) => d.embedding);
    if (vectors.length !== input.length || vectors.some((v) => !Array.isArray(v) || v.length !== DIMENSIONS)) throw new HttpError(502, 'embeddings_failed', { status: 'shape' });
    return vectors;
  }

  return {
    model: modelId,
    /** The texts' vectors, in their order, BATCH a request, for the workspace `tenant`. */
    async embed(texts, { tenant } = {}) {
      const out = [];
      for (let i = 0; i < texts.length; i += BATCH) out.push(...(await post(texts.slice(i, i + BATCH).map((t) => String(t).slice(0, TEXT_MAX)), tenant)));
      return out;
    },
    /** A question's vector, with the instruction the model reads it by, for the workspace `tenant`. */
    async query(text, { tenant } = {}) {
      return (await post([`${QUERY}${String(text).slice(0, TEXT_MAX)}`], tenant))[0];
    },
  };
}

/** The embedder `env` names, EMBED_URL and EMBED_KEY (MI-58); null without both: the search is by words alone. */
export function embedderFromEnv(env, meter = null, fetch = globalThis.fetch) {
  return createEmbedder({ url: env.EMBED_URL, key: env.EMBED_KEY, model: env.EMBED_MODEL, meter, fetch });
}

/** A vector as pgvector reads it. */
export const vectorText = (v) => `[${v.join(',')}]`;
