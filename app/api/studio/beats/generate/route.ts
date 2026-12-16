import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const maxDuration = 120;

const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RATE_LIMIT_MAX_PER_USER = 5;
const userRateHits = new Map<string, number[]>();

function checkUserRateLimit(userId: string): boolean {
  const now = Date.now();
  const prev = (userRateHits.get(userId) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (prev.length >= RATE_LIMIT_MAX_PER_USER) {
    userRateHits.set(userId, prev);
    return false;
  }
  prev.push(now);
  userRateHits.set(userId, prev);
  return true;
}

interface ExpandedBeatPrompt {
  title: string;
  bpm: number;
  key: string;
  prompt: string;
}

async function expandBeatPromptWithGemini(
  apiKey: string,
  userPrompt: string
): Promise<ExpandedBeatPrompt> {
  const fallback: ExpandedBeatPrompt = {
    title: userPrompt.slice(0, 36).trim() || 'Beat IA RGodBeat',
    bpm: 130,
    key: 'A minor',
    prompt: `Pure instrumental music producer beat, NO vocals, NO singing, NO rap, NO lyrics, NO spoken voice. ${userPrompt}. Clean studio mix, punchy drums, tight sub-bass, clear harmonic headroom for vocal recording.`,
  };

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `You are an elite urban music producer. Convert this user beat idea into a concise JSON object for an AI instrumental music generator (Google Lyria).
User request: "${userPrompt}"

Rules:
- ALWAYS make it a 100% PURE INSTRUMENTAL BEAT (explicitly forbid vocals, singing, humming, rap, choir words, or lyrics).
- Keep the mix clean, modern, and leaving open midrange space for an artist to record vocals on top.
- Return ONLY valid JSON with keys: "title" (short catchy beat name, max 4 words), "bpm" (integer 70-175), "key" (e.g. "A minor", "F# minor", "C major"), "prompt" (rich 2-sentence English production prompt specifying genre, exact BPM, key, drums/808s, melody instruments, mood, and strictly NO vocals).`,
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.7,
          },
        }),
      }
    );

    if (!res.ok) return fallback;
    const data = await res.json();
    const rawText: string =
      data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(rawText) as Partial<ExpandedBeatPrompt>;
    if (!parsed?.prompt || typeof parsed.prompt !== 'string') return fallback;

    const cleanBpm =
      typeof parsed.bpm === 'number' && Number.isFinite(parsed.bpm)
        ? Math.max(70, Math.min(175, Math.round(parsed.bpm)))
        : 130;

    return {
      title: (parsed.title || fallback.title).slice(0, 48),
      bpm: cleanBpm,
      key: typeof parsed.key === 'string' && parsed.key.trim() ? parsed.key.trim() : 'A minor',
      prompt: `${parsed.prompt.trim()} Pure instrumental only, strictly NO vocals, NO singing, NO lyrics.`,
    };
  } catch {
    return fallback;
  }
}

function extractAudioFromInteraction(payload: unknown): {
  mimeType: string;
  data: string;
} | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;

  const inspectList = (items: unknown): { mimeType: string; data: string } | null => {
    if (!Array.isArray(items)) return null;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (rec.type === 'audio' && typeof rec.data === 'string' && rec.data.length > 0) {
        return {
          mimeType: typeof rec.mime_type === 'string' ? rec.mime_type : 'audio/mp3',
          data: rec.data,
        };
      }
      if (Array.isArray(rec.content)) {
        const nested = inspectList(rec.content);
        if (nested) return nested;
      }
    }
    return null;
  };

  return inspectList(obj.outputs) || inspectList(obj.steps);
}

export async function POST(req: NextRequest) {
  // Feature flag: stays cleanly in Coming Soon until billing is enabled & flag set to "true"
  if (process.env.NEXT_PUBLIC_BEAT_CREATOR_ENABLED !== 'true') {
    return NextResponse.json(
      {
        code: 'COMING_SOON',
        error: 'El Creador de Beats IA estará disponible muy pronto.',
      },
      { status: 503 }
    );
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Falta configurar GEMINI_API_KEY en el servidor.' },
      { status: 500 }
    );
  }

  // Authenticate user to protect API quota & billing
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: 'Inicia sesión para generar beats con IA.' },
      { status: 401 }
    );
  }

  if (!checkUserRateLimit(user.id)) {
    return NextResponse.json(
      { error: 'Alcanzaste el límite temporal de generación (5 beats/hora). Intenta más tarde.' },
      { status: 429 }
    );
  }

  let body: { prompt?: string; mode?: 'clip' | 'full' };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
  }

  const userPrompt = (body.prompt || '').trim();
  if (userPrompt.length < 3 || userPrompt.length > 300) {
    return NextResponse.json(
      { error: 'Escribe una descripción entre 3 y 300 caracteres.' },
      { status: 400 }
    );
  }

  const expanded = await expandBeatPromptWithGemini(apiKey, userPrompt);
  const model = body.mode === 'full' ? 'lyria-3.5' : 'lyria-3-clip-preview';

  try {
    const lyriaRes = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/interactions',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          model,
          input: expanded.prompt,
          store: false,
        }),
      }
    );

    const lyriaJson = await lyriaRes.json().catch(() => null);

    if (!lyriaRes.ok) {
      const apiMsg =
        lyriaJson?.error?.message || `Error del generador musical (${lyriaRes.status}).`;
      const isFreeTierQuota =
        lyriaRes.status === 429 && /free tier|limit:\s*0/i.test(apiMsg);
      return NextResponse.json(
        {
          code: isFreeTierQuota ? 'BILLING_REQUIRED' : 'LYRIA_ERROR',
          error: isFreeTierQuota
            ? 'La clave de Gemini necesita activar facturación (Pay-as-you-go) en Google AI Studio para usar Lyria.'
            : apiMsg,
        },
        { status: lyriaRes.status === 429 ? 429 : 502 }
      );
    }

    const audio = extractAudioFromInteraction(lyriaJson);
    if (!audio) {
      return NextResponse.json(
        { error: 'El modelo completó la solicitud pero no devolvió audio.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      title: expanded.title,
      bpm: expanded.bpm,
      key: expanded.key,
      expandedPrompt: expanded.prompt,
      mimeType: audio.mimeType,
      audioBase64: audio.data,
    });
  } catch (err) {
    console.error('Beat generation error:', err);
    return NextResponse.json(
      { error: 'No se pudo conectar con el generador de beats. Intenta nuevamente.' },
      { status: 502 }
    );
  }
}
