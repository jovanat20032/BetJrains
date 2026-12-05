import type { Object3D } from 'three';
import type { AgentId, AgentInfo } from '../../shared/types';

export type ModelName = 'plane' | 'coin' | 'obstacle' | 'boost';

export function loadModel(_name: ModelName): Promise<Object3D | null> {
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