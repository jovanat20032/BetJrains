// POST { id, nickname, agent } -> { id, nickname, agent }
// Validates nickname (2–16 chars, profanity) and upserts players. Only path for writing players.
import { checkNickname } from '../_shared/shared/nickname.ts';
import { error, handler, isAgent, isUuid, json, serviceClient } from '../_shared/http.ts';

Deno.serve(
  handler(async (body) => {
    const { id, nickname, agent } = body;
    if (!isUuid(id)) return error('bad_player_id');
    if (!isAgent(agent)) return error('bad_agent');
    if (typeof nickname !== 'string') return error('nickname_too_short');
    const check = checkNickname(nickname);
    if (!check.ok) return error(`nickname_${check.reason}`);

    const db = serviceClient();
    const { data, error: e } = await db
      .from('players')
      .upsert({ id, nickname: check.nickname, agent, updated_at: new Date().toISOString() }, { onConflict: 'id' })
      .select('id, nickname, agent')
      .single();
    if (e) throw e;
    return json(data);
  }),
);
