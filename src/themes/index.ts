import type { Theme, ThemeId } from '../../shared/types';

export const THEMES: Partial<Record<ThemeId, Theme>> = {
  pycharm: {
    id: 'pycharm',
    name: 'PyCharm',
    gradient: ['#FE2857', '#FC801D'],
    background: '#191A1C',
    accent: '#FE2857',
  },
  intellij: {
    id: 'intellij',
    name: 'IntelliJ IDEA',
    gradient: ['#FF318C', '#6B57FF'],
    background: '#191A1C',
    accent: '#6B57FF',
  },
  webstorm: {
    id: 'webstorm',
    name: 'WebStorm',
    gradient: ['#087CFA', '#07C3F2'],
    background: '#191A1C',
    accent: '#087CFA',
  },
  goland: {
    id: 'goland',
    name: 'GoLand',
    gradient: ['#21D789', '#3DEA62'],
    background: '#191A1C',
    accent: '#21D789',
  },
};

export const AVAILABLE_THEMES: Theme[] = Object.values(THEMES).filter(
  (theme): theme is Theme => theme !== undefined,
);