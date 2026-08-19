/**
 * api/_gemini.ts — shared by the deployed serverless function and the local dev
 * middleware. The leading underscore keeps Vercel from routing it as an endpoint.
 *
 * The model ONLY transcribes English into the condition language. It never
 * computes a truth table, a minimisation or a gate count: the engine does all of
 * that from the transcription, and the transcription is shown to the reader.
 */

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

/** First choice. If the key cannot use it, we ask the API what it can use. */
export const DEFAULT_MODEL = 'gemini-2.5-flash';

/** Remembered for the rest of the process once a working model is found. */
let resolvedModel: string | null = null;

export const SYSTEM = `You rewrite digital-logic word problems into a small fixed line format.
Output ONLY those lines. No code fences, no commentary, no explanation, no blank preamble.

FORMAT
  # comment
  vars: A B C D            one line, the variable letters in the order the question defines them
  A = short label          one per variable, reusing the question's own wording
  on: <expr>               a condition that drives the output to 1
  only if: <expr>          a requirement ANDed onto the whole function
  never: <expr>            an override that forces the output to 0 no matter what
  minterms: 1, 4, 9        only when the question gives a minterm list
  dontcare: 3, 5           only when the question gives don't-cares

EXPRESSIONS use and, or, not, parentheses, and these counting forms:
  at least K of (X, Y, Z)   at most K of (...)   exactly K of (...)
  majority of (...)         any of (...)   all of (...)   none of (...)

RULES
1. Keep the variable letters exactly as defined, in the order the question lists them.
2. "X overrides every other condition" / "X must disable the system" / "X must deny" -> never: X
3. CRITICAL: when something is suppressed only PARTLY - "during maintenance the
   temperature and pressure alarms are suppressed, but smoke and gas still fire" -
   do NOT write never:. That would kill the surviving paths too. Write the cases out
   explicitly as separate on: lines, one for the override active and one for it inactive.
4. Never invent a condition the question does not state.
5. Output nothing but the lines.

EXAMPLE INPUT
A water pump is controlled by:
L: water level is low
T: storage-tank demand is active
M: manual-start switch is active
E: emergency shutdown is active
The pump should operate when:
1. The water level is low and the tank demands water.
2. Manual start is active and the water level is low.
3. Emergency shutdown must override every other condition.
Let the pump-control output be P(L, T, M, E).

EXAMPLE OUTPUT
# Water-pump controller
vars: L T M E
L = water level is low
T = storage-tank demand is active
M = manual-start switch is active
E = emergency shutdown is active

on: L and T
on: M and L
never: E

EXAMPLE INPUT
An industrial alarm has inputs T, P, S, G, R (R is maintenance mode).
The alarm turns on when any two or more of T, P and S are active; when gas
leakage G is detected irrespective of T, P and S; and during maintenance mode
temperature- and pressure-related alarms are suppressed, but smoke or gas
detection must still activate the alarm.

EXAMPLE OUTPUT
# Industrial alarm system
vars: T P S G R
T = temperature above limit
P = pressure above limit
S = smoke detected
G = gas leakage detected
R = maintenance mode active

on: not R and at least 2 of (T, P, S)
on: not R and G
on: R and S
on: R and G`;

/** Every model this key may call with generateContent. */
async function listModels(key: string): Promise<string[]> {
  try {
    const r = await fetch(`${BASE}/models`, { headers: { 'x-goog-api-key': key } });
    if (!r.ok) return [];
    const d = (await r.json()) as {
      models?: { name?: string; supportedGenerationMethods?: string[] }[];
    };
    return (d.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => (m.name ?? '').replace(/^models\//, ''))
      .filter(Boolean);
  } catch {
    return [];
  }
}

/** Prefer a cheap, current, general-purpose text model over a dated snapshot.
    Exported so the choice is covered by tests rather than assumed. */
export function pickModel(names: string[]): string | undefined {
  const score = (n: string): number => {
    let s = 0;
    if (/flash/.test(n)) s += 5;
    if (/lite/.test(n)) s += 1;
    if (/(vision|embedding|aqa|image|imagen|tts|audio|live|veo)/.test(n)) s -= 20;
    if (/(preview|exp)/.test(n)) s -= 3;
    if (/\d{3,}/.test(n)) s -= 1;          // a bare alias outlives a dated build
    const gen = /gemini-(\d+)\.(\d+)/.exec(n);
    if (gen) s += Number(gen[1]) * 2 + Number(gen[2]) / 10;
    return s;
  };
  return [...names].sort((a, b) => score(b) - score(a))[0];
}

async function callModel(model: string, key: string, text: string): Promise<globalThis.Response> {
  return fetch(`${BASE}/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 1200 },
    }),
  });
}

export type TranslateResult =
  | { ok: true; conditions: string }
  | { ok: false; status: number; error: string };

export async function translateToConditions(
  text: string,
  key: string | undefined,
  model?: string,
): Promise<TranslateResult> {
  if (!key) {
    return {
      ok: false,
      status: 501,
      error: 'No GEMINI_API_KEY is set, so translation is off. Add one to .env (local) or to your Vercel environment variables, then restart. Everything else works without it.',
    };
  }
  const trimmed = text.trim().slice(0, 8000);
  if (!trimmed) return { ok: false, status: 400, error: 'Paste the question first.' };

  const first = model || resolvedModel || DEFAULT_MODEL;
  const tried: string[] = [first];
  let available: string[] = [];
  let res: globalThis.Response;
  try {
    res = await callModel(first, key, trimmed);
  } catch {
    return { ok: false, status: 502, error: 'Could not reach the model API. Check your connection.' };
  }

  // A 404 means this key cannot use that model name. Model names come and go, so
  // rather than guessing again, ask the API what this key can actually call.
  if (res.status === 404 && !model) {
    available = await listModels(key);
    if (available.length === 0) {
      return {
        ok: false,
        status: 502,
        error: 'This key cannot call any text model. Check that the Generative Language API is enabled for the key, then try a fresh key from aistudio.google.com/apikey.',
      };
    }
    const alt = pickModel(available);
    if (!alt) {
      return { ok: false, status: 502, error: `No usable text model for this key. It offers: ${available.slice(0, 8).join(', ')}.` };
    }
    tried.push(alt);
    try {
      res = await callModel(alt, key, trimmed);
    } catch {
      return { ok: false, status: 502, error: 'Could not reach the model API. Check your connection.' };
    }
    if (res.ok) resolvedModel = alt;
  } else if (res.ok) {
    resolvedModel = first;
  }

  if (!res.ok) {
    if (res.status === 400 || res.status === 403) {
      return { ok: false, status: 502, error: `The model API replied ${res.status}. The key is probably wrong, restricted, or the Generative Language API is not enabled for it.` };
    }
    if (res.status === 429) {
      return { ok: false, status: 502, error: 'Rate limited by the model API. Wait a minute and try again.' };
    }
    // Name what was tried and what the key offers, so the message alone is
    // enough to tell a stale build from a genuine model problem.
    const offers = available.length ? ` This key offers: ${available.slice(0, 6).join(', ')}.` : '';
    return {
      ok: false,
      status: 502,
      error: `The model API replied ${res.status} for ${tried.join(' and ')}.${offers}`,
    };
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const out = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .replace(/```[a-z]*\n?/gi, '')
    .trim();

  if (!out) return { ok: false, status: 502, error: 'The model returned nothing usable. Try again.' };
  return { ok: true, conditions: out };
}
