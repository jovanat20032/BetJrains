// Common helpers for BetJrains Edge Functions (Deno).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

export const error = (code: string, status = 400) => json({ error: code }, status);

export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
}

/** Wraps a handler with CORS preflight, POST-only, JSON parsing and a 500 fallback. */
export function handler(fn: (body: Record<string, unknown>) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method !== 'POST') return error('method_not_allowed', 405);
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return error('bad_json');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return error('bad_body');
    try {
      return await fn(body as Record<string, unknown>);
    } catch (e) {
      console.error(e);
      return error('internal', 500);
    }
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

export const AGENTS = ['claude-code', 'chatgpt', 'copilot', 'gemini', 'junie'] as const;
export const THEMES = ['pycharm', 'intellij', 'webstorm', 'goland', 'rider', 'clion', 'rustrover', 'phpstorm'] as const;
export const isAgent = (v: unknown): v is (typeof AGENTS)[number] => AGENTS.includes(v as never);
export const isTheme = (v: unknown): v is (typeof THEMES)[number] => THEMES.includes(v as never);

/** Fire-and-forget broadcast through the Realtime REST endpoint (no websocket needed). */
export async function broadcast(topic: string, event: string, payload: unknown): Promise<void> {
  try {
    await fetch(`${Deno.env.get('SUPABASE_URL')}/realtime/v1/api/broadcast`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
      },
      body: JSON.stringify({ messages: [{ topic, event, payload }] }),
    });
  } catch (e) {
    console.warn('broadcast failed', e);
  }
}
