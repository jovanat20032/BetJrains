// Nickname rules shared by the client (src/api) and the register-player Edge Function.
// Kept tiny on purpose: a short blocklist + leetspeak normalisation, not a full moderation system.
export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 16;

// Matched anywhere in the name (catches "xXkurac99Xx"). Only words that don't occur inside real names.
const BLOCKLIST = [
  'fuck', 'bitch', 'nigger', 'nigga', 'faggot', 'retard', 'whore', 'hitler', 'pussy', 'asshole',
  // sr / ex-yu
  'kurac', 'kurc', 'picka', 'pička', 'jebem', 'jebi', 'jebo', 'govno', 'kurva', 'drolja', 'pizd', 'šupak',
];
// Matched only as a whole word: these hide inside real names (Yoshitaka, Scunthorpe, Grape, Ignazio,
// Pedersen, Dickens, Hitchcock, Penistone).
const WORDLIST = ['shit', 'cunt', 'rape', 'slut', 'nazi', 'peder', 'dick', 'cock', 'penis', 'porn', 'sex', 'cum', 'anal'];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/[013457@$!]/g, (c) => LEET[c] ?? c)
    .replace(/[^\p{L}]/gu, '');
}

export type NicknameCheck = { ok: true; nickname: string } | { ok: false; reason: 'too_short' | 'too_long' | 'profanity' };

export function checkNickname(raw: string): NicknameCheck {
  const nickname = (raw ?? '').trim().replace(/\s+/g, ' ');
  const len = [...nickname].length;
  if (len < NICKNAME_MIN) return { ok: false, reason: 'too_short' };
  if (len > NICKNAME_MAX) return { ok: false, reason: 'too_long' };
  const n = normalise(nickname);
  if (BLOCKLIST.some((w) => n.includes(normalise(w)))) return { ok: false, reason: 'profanity' };
  const words = nickname.split(/[^\p{L}0-9@$!]+/u).map(normalise).filter(Boolean);
  if (words.some((w) => WORDLIST.includes(w))) return { ok: false, reason: 'profanity' };
  return { ok: true, nickname };
}
