/**
 * api/translate.ts — Vercel edge function backing the Translate button.
 * All the work is in _gemini.ts so the local dev server can share it.
 */
import { translateToConditions } from './_gemini';

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return Response.json({ error: 'Use POST.' }, { status: 405 });

  let text = '';
  try {
    const body = (await req.json()) as { text?: string };
    text = body.text ?? '';
  } catch {
    return Response.json({ error: 'Send JSON shaped like { "text": "..." }.' }, { status: 400 });
  }

  const out = await translateToConditions(
    text,
    process.env['GEMINI_API_KEY'],
    process.env['GEMINI_MODEL'],
  );
  return out.ok
    ? Response.json({ conditions: out.conditions })
    : Response.json({ error: out.error }, { status: out.status });
}

export const config = { runtime: 'edge' };
