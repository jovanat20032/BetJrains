import { DEFAULT_PLANE_BY_AGENT, DEFAULT_PLANE_ID } from '../../shared/constants';
import type { AgentId, PlaneId } from '../../shared/types';

export { DEFAULT_PLANE_ID, isPlaneId } from '../../shared/constants';

export interface PlaneOption {
  id: PlaneId;
  name: string;
  detail: string;
  file: string;
  previewFile: string;
  agent: AgentId;
}

export const PLANES: readonly PlaneOption[] = [
  {
    id: 'claude-plane',
    name: 'Claude Code',
    detail: 'Low-poly warbird',
    file: 'claude_plane.glb',
    previewFile: 'claude_plane-preview.svg',
    agent: 'claude-code',
  },
  {
    id: 'chatgpt-spitfire',
    name: 'ChatGPT',
    detail: 'Spitfire',
    file: 'chatgpt_spitfire_plane.glb',
    previewFile: 'chatgpt_spitfire_plane-preview.svg',
    agent: 'chatgpt',
  },
  {
    id: 'copilot-concord',
    name: 'GitHub Copilot',
    detail: 'Concorde',
    file: 'github_copilot_concord.glb',
    previewFile: 'github_copilot_concord-preview.svg',
    agent: 'copilot',
  },
  {
    id: 'gemini-plane',
    name: 'Gemini',
    detail: 'Jet',
    file: 'gemini_plane_boing.glb',
    previewFile: 'gemini_plane_boing-preview.svg',
    agent: 'gemini',
  },
  {
    id: 'junie-ufo',
    name: 'Junie',
    detail: 'UFO',
    file: 'junie_ufo.glb',
    previewFile: 'junie_ufo-preview.svg',
    agent: 'junie',
  },
];

export function getDefaultPlaneId(agent: AgentId): PlaneId {
  return DEFAULT_PLANE_BY_AGENT[agent] ?? DEFAULT_PLANE_ID;
}

export function getPlaneAssetUrl(planeId: PlaneId): string {
  const plane = PLANES.find((option) => option.id === planeId) ?? PLANES[0];
  return `${import.meta.env.BASE_URL}assets/${plane.file}`;
}

export function getPlanePreviewUrl(planeId: PlaneId): string {
  const plane = PLANES.find((option) => option.id === planeId) ?? PLANES[0];
  return `${import.meta.env.BASE_URL}assets/${plane.previewFile}`;
}