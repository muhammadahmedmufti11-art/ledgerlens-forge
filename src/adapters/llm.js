// Optional Forge LLM pass. Only runs when the rule-based extractor misses the amount,
// category or vendor, e.g. "Took the team to Zuma after the launch, came to about
// eleven hundred quid". Everything stays on Atlassian's platform (Runs on Atlassian).
import { chat, list } from '@forge/llm';

let modelId = null;

async function pickModel() {
  if (modelId) return modelId;
  const models = (await list())?.models || [];
  const active = models.filter((m) => (m.status || 'active') === 'active');
  const prefer = ['haiku', 'sonnet', 'opus'];
  for (const cls of prefer) {
    const m = active.find((x) => (x.class || x.modelClass || '').toLowerCase() === cls || String(x.id || x.model).includes(cls));
    if (m) return (modelId = m.id || m.model);
  }
  if (active[0]) return (modelId = active[0].id || active[0].model);
  throw new Error('No Forge LLM model available');
}

export function llmEnabled() {
  return String(process.env.LEDGERLENS_USE_LLM ?? 'true').toLowerCase() !== 'false';
}

/**
 * @param {string} text request text
 * @param {string[]} categories matrix category names
 * @returns {Promise<null|{amount?:number,currency?:string,category?:string,vendor?:string}>}
 */
export async function llmExtract(text, categories) {
  if (!llmEnabled()) return null;
  try {
    const model = await pickModel();
    const res = await chat({
      model,
      max_completion_tokens: 300,
      messages: [
        {
          role: 'system',
          content:
            'You extract fields from expense and purchase requests. Reply with one JSON object only, no prose. ' +
            'Keys: amount (number or null), currency (ISO code or null), category (one of the given categories or null), ' +
            'vendor (string or null). Never guess an amount that is not written.',
        },
        { role: 'user', content: `Categories: ${categories.join(', ')}\n\nRequest:\n${text.slice(0, 4000)}` },
      ],
    });
    const out = res?.choices?.[0]?.message?.content;
    const str = Array.isArray(out) ? out.map((p) => p.text || '').join('') : String(out || '');
    const m = str.match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  } catch (e) {
    console.warn('LedgerLens LLM extraction skipped:', e?.message || e);
    return null;
  }
}
