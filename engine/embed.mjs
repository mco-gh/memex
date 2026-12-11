// Sentence embeddings, computed on the GitHub Actions runner itself: no API, no key,
// and nothing you've saved is sent to any AI service. all-MiniLM-L6-v2 is small (23 MB
// quantized), fast on a CPU, and good at "are these two texts about the same thing?".
import { env, pipeline } from '@huggingface/transformers';

export const MODEL = 'Xenova/all-MiniLM-L6-v2';
const BATCH = 16;

let extractor;

export async function embed(texts) {
  if (!texts.length) return [];
  if (process.env.READER_MODEL_CACHE) env.cacheDir = process.env.READER_MODEL_CACHE;
  extractor ??= await pipeline('feature-extraction', MODEL, { dtype: 'q8' });
  const out = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH).map((t) => t.slice(0, 2000));
    const tensor = await extractor(batch, { pooling: 'mean', normalize: true });
    out.push(...tensor.tolist());
  }
  return out;
}
