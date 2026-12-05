import type { Object3D } from 'three';
import type { AgentId, AgentInfo } from '../../shared/types';
import { createDoubleTokenModel, createIdeTokenMesh, type IdeTokenId } from './ideTokens';

export * from './ideTokens';

export type ModelName = 'plane' | 'coin' | 'obstacle' | 'boost' | 'double-token';

export function loadModel(name: ModelName, tokenId: IdeTokenId = 'ij'): Promise<Object3D | null> {
  if (name === 'coin') {
    return Promise.resolve(createIdeTokenMesh(tokenId));
  }
  if (name === 'double-token') {
    return Promise.resolve(createDoubleTokenModel().group);
  }
  return Promise.resolve(null);
}

export const AGENTS: Record<AgentId, AgentInfo> = {
  'claude-code': {
    id: 'claude-code',
    name: 'Claude Code',
    logoUrl: '',
    boostDescription: 'Kratko ubrzanje na startu',
  },
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    logoUrl: '',
    boostDescription: 'Štit: prva prepreka ne usporava',
  },
  copilot: {
    id: 'copilot',
    name: 'GitHub Copilot',
    logoUrl: '',
    boostDescription: 'Magnet privlači tokene prvih 5 sekundi',
  },
  gemini: {
    id: 'gemini',
    name: 'Gemini',
    logoUrl: '',
    boostDescription: 'Brže promene polja prvih 5 sekundi',
  },
  junie: {
    id: 'junie',
    name: 'Junie',
    logoUrl: '',
    boostDescription: 'Kratko ubrzanje na startu',
  },
};