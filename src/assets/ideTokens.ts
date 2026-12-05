import * as THREE from 'three';

export type IdeTokenId =
  | 'ij'
  | 'pc'
  | 'ws'
  | 'rd'
  | 'cl'
  | 'ps'
  | 'go'
  | 'rm'
  | 'rr'
  | 'dg'
  | 'as'
  | 'mps'
  | 'dl';

export interface IdeTokenShard {
  /** Polygon vertices normalized to [0..1] in canvas space */
  points: ReadonlyArray<readonly [number, number]>;
  color: string;
  alpha?: number;
}

export interface IdeTokenSpec {
  id: IdeTokenId;
  code: string;
  name: string;
  /** Frosted glass tile base gradient (top-left -> bottom-right) */
  tileGradient: readonly [string, string, string];
  /** Faceted low-poly shards behind the black IDE emblem */
  shards: readonly IdeTokenShard[];
  /** Letter color inside the black square */
  textColor: string;
  /** JetBrains signature bottom-left bar color */
  barColor: string;
  /** 3D beveled acrylic rim color */
  rimColor: string;
  /** Subtle emissive glow tint for dark tunnels */
  emissiveColor: string;
  /** Special Android Studio speech-bubble + compass badge */
  variant?: 'standard' | 'android-studio';
}

export const IDE_TOKENS: readonly IdeTokenSpec[] = [
  {
    id: 'ij',
    code: 'IJ',
    name: 'IntelliJ IDEA',
    tileGradient: ['#ffb48a', '#e8798e', '#4b7df5'],
    shards: [
      { points: [[0.1, 0.24], [0.58, 0.08], [0.36, 0.56]], color: '#ff6d3b', alpha: 0.92 },
      { points: [[0.52, 0.08], [0.92, 0.34], [0.64, 0.62]], color: '#1b82ff', alpha: 0.92 },
      { points: [[0.08, 0.56], [0.46, 0.48], [0.24, 0.92]], color: '#ff3b6b', alpha: 0.92 },
      { points: [[0.42, 0.6], [0.92, 0.68], [0.56, 0.92]], color: '#1966f5', alpha: 0.94 },
      { points: [[0.2, 0.78], [0.56, 0.72], [0.38, 0.94]], color: '#fe2857', alpha: 0.85 },
    ],
    textColor: '#fff5ee',
    barColor: '#ff7a45',
    rimColor: '#ff8a65',
    emissiveColor: '#ff5d47',
  },
  {
    id: 'pc',
    code: 'PC',
    name: 'PyCharm',
    tileGradient: ['#8ef2b5', '#42d98e', '#e8f553'],
    shards: [
      { points: [[0.1, 0.2], [0.64, 0.08], [0.42, 0.52]], color: '#21d789', alpha: 0.92 },
      { points: [[0.56, 0.1], [0.92, 0.38], [0.62, 0.58]], color: '#17c98e', alpha: 0.86 },
      { points: [[0.08, 0.54], [0.44, 0.44], [0.3, 0.9]], color: '#2ee38b', alpha: 0.9 },
      { points: [[0.34, 0.64], [0.92, 0.52], [0.76, 0.92]], color: '#fcf84a', alpha: 0.96 },
      { points: [[0.24, 0.76], [0.62, 0.7], [0.48, 0.93]], color: '#9cf23d', alpha: 0.9 },
    ],
    textColor: '#e8ff6b',
    barColor: '#c9f94b',
    rimColor: '#67e883',
    emissiveColor: '#36d97e',
  },
  {
    id: 'ws',
    code: 'WS',
    name: 'WebStorm',
    tileGradient: ['#8ceeff', '#26b6f5', '#1574e6'],
    shards: [
      { points: [[0.12, 0.24], [0.5, 0.08], [0.38, 0.52]], color: '#00d2e0', alpha: 0.92 },
      { points: [[0.46, 0.08], [0.88, 0.16], [0.66, 0.46]], color: '#f7ec4c', alpha: 0.88 },
      { points: [[0.66, 0.22], [0.94, 0.62], [0.58, 0.72]], color: '#0a84ff', alpha: 0.92 },
      { points: [[0.08, 0.58], [0.46, 0.52], [0.32, 0.92]], color: '#00c4d9', alpha: 0.9 },
      { points: [[0.36, 0.68], [0.86, 0.78], [0.52, 0.94]], color: '#087cfa', alpha: 0.94 },
    ],
    textColor: '#32e2ff',
    barColor: '#32e2ff',
    rimColor: '#2ec6ff',
    emissiveColor: '#00b4f5',
  },
  {
    id: 'rd',
    code: 'RD',
    name: 'Rider',
    tileGradient: ['#ff8ac9', '#db2b79', '#e04f4a'],
    shards: [
      { points: [[0.14, 0.14], [0.62, 0.08], [0.44, 0.52]], color: '#ff2f92', alpha: 0.92 },
      { points: [[0.54, 0.12], [0.92, 0.36], [0.64, 0.6]], color: '#c91268', alpha: 0.92 },
      { points: [[0.08, 0.48], [0.42, 0.52], [0.22, 0.9]], color: '#e6196b', alpha: 0.9 },
      { points: [[0.46, 0.66], [0.92, 0.62], [0.72, 0.92]], color: '#ff8a24', alpha: 0.94 },
      { points: [[0.24, 0.78], [0.64, 0.74], [0.46, 0.94]], color: '#ff3d6e', alpha: 0.88 },
    ],
    textColor: '#ff968f',
    barColor: '#ff7085',
    rimColor: '#eb4484',
    emissiveColor: '#dd1e6c',
  },
  {
    id: 'cl',
    code: 'CL',
    name: 'CLion',
    tileGradient: ['#7ef5d4', '#22c2a2', '#178f82'],
    shards: [
      { points: [[0.12, 0.18], [0.64, 0.08], [0.42, 0.5]], color: '#2bf2a8', alpha: 0.92 },
      { points: [[0.54, 0.12], [0.92, 0.4], [0.62, 0.58]], color: '#00c4d4', alpha: 0.88 },
      { points: [[0.08, 0.52], [0.46, 0.48], [0.28, 0.92]], color: '#3977f0', alpha: 0.82 },
      { points: [[0.38, 0.66], [0.92, 0.56], [0.66, 0.94]], color: '#1be09b', alpha: 0.92 },
      { points: [[0.22, 0.76], [0.58, 0.7], [0.44, 0.92]], color: '#14b898', alpha: 0.88 },
    ],
    textColor: '#4bf5ba',
    barColor: '#4bf5ba',
    rimColor: '#2fd8a6',
    emissiveColor: '#19c293',
  },
  {
    id: 'ps',
    code: 'PS',
    name: 'PhpStorm',
    tileGradient: ['#e28eff', '#945bf5', '#5c52e0'],
    shards: [
      { points: [[0.12, 0.22], [0.6, 0.08], [0.42, 0.52]], color: '#f23bd6', alpha: 0.92 },
      { points: [[0.52, 0.1], [0.92, 0.36], [0.62, 0.62]], color: '#8f47ff', alpha: 0.92 },
      { points: [[0.08, 0.54], [0.44, 0.5], [0.24, 0.9]], color: '#b43cff', alpha: 0.9 },
      { points: [[0.4, 0.66], [0.9, 0.64], [0.58, 0.94]], color: '#4568ff', alpha: 0.92 },
      { points: [[0.24, 0.76], [0.6, 0.72], [0.42, 0.92]], color: '#d44aff', alpha: 0.88 },
    ],
    textColor: '#e382ff',
    barColor: '#d972ff',
    rimColor: '#a663ff',
    emissiveColor: '#8d47f5',
  },
  {
    id: 'go',
    code: 'GO',
    name: 'GoLand',
    tileGradient: ['#80eeff', '#45a8f7', '#b842ed'],
    shards: [
      { points: [[0.1, 0.22], [0.6, 0.08], [0.44, 0.52]], color: '#00e2ff', alpha: 0.92 },
      { points: [[0.54, 0.1], [0.92, 0.36], [0.64, 0.62]], color: '#298aff', alpha: 0.9 },
      { points: [[0.08, 0.54], [0.46, 0.52], [0.3, 0.92]], color: '#00d4f0', alpha: 0.92 },
      { points: [[0.42, 0.64], [0.94, 0.58], [0.72, 0.94]], color: '#e63ad0', alpha: 0.94 },
      { points: [[0.26, 0.78], [0.66, 0.72], [0.5, 0.94]], color: '#8e42ff', alpha: 0.9 },
    ],
    textColor: '#45e8ff',
    barColor: '#45e8ff',
    rimColor: '#4cc4ff',
    emissiveColor: '#2ea8f5',
  },
  {
    id: 'rm',
    code: 'RM',
    name: 'RubyMine',
    tileGradient: ['#ff8a73', '#de2f42', '#ab1630'],
    shards: [
      { points: [[0.14, 0.2], [0.58, 0.07], [0.42, 0.5]], color: '#ff9633', alpha: 0.92 },
      { points: [[0.52, 0.09], [0.92, 0.34], [0.62, 0.6]], color: '#f22c3d', alpha: 0.94 },
      { points: [[0.08, 0.54], [0.44, 0.48], [0.24, 0.92]], color: '#ff6f24', alpha: 0.92 },
      { points: [[0.38, 0.66], [0.92, 0.6], [0.64, 0.94]], color: '#d41332', alpha: 0.95 },
      { points: [[0.22, 0.76], [0.6, 0.72], [0.44, 0.93]], color: '#ff4733', alpha: 0.88 },
    ],
    textColor: '#ff634d',
    barColor: '#ff634d',
    rimColor: '#ed4242',
    emissiveColor: '#d92136',
  },
  {
    id: 'rr',
    code: 'RR',
    name: 'RustRover',
    tileGradient: ['#ffe09c', '#f5a542', '#e07a24'],
    shards: [
      { points: [[0.12, 0.2], [0.62, 0.08], [0.44, 0.52]], color: '#ffca47', alpha: 0.92 },
      { points: [[0.54, 0.1], [0.92, 0.38], [0.64, 0.6]], color: '#ff9429', alpha: 0.92 },
      { points: [[0.08, 0.54], [0.46, 0.48], [0.26, 0.92]], color: '#f7781c', alpha: 0.92 },
      { points: [[0.4, 0.64], [0.92, 0.58], [0.68, 0.94]], color: '#eb6317', alpha: 0.94 },
      { points: [[0.24, 0.76], [0.62, 0.7], [0.48, 0.93]], color: '#ffad33', alpha: 0.88 },
    ],
    textColor: '#ffb94d',
    barColor: '#ffb94d',
    rimColor: '#f5a138',
    emissiveColor: '#e87f1e',
  },
  {
    id: 'dg',
    code: 'DG',
    name: 'DataGrip',
    tileGradient: ['#ff96d5', '#df3b99', '#a6217a'],
    shards: [
      { points: [[0.12, 0.2], [0.62, 0.08], [0.44, 0.52]], color: '#ff47a3', alpha: 0.92 },
      { points: [[0.52, 0.1], [0.92, 0.36], [0.62, 0.62]], color: '#a836e8', alpha: 0.92 },
      { points: [[0.08, 0.54], [0.44, 0.5], [0.22, 0.92]], color: '#ff2b8a', alpha: 0.92 },
      { points: [[0.4, 0.66], [0.92, 0.62], [0.64, 0.94]], color: '#d42080', alpha: 0.94 },
      { points: [[0.22, 0.76], [0.6, 0.72], [0.46, 0.93]], color: '#ff5eb0', alpha: 0.88 },
    ],
    textColor: '#ff7ec9',
    barColor: '#ff7ec9',
    rimColor: '#eb49a4',
    emissiveColor: '#d42688',
  },
  {
    id: 'as',
    code: 'AS',
    name: 'Android Studio',
    tileGradient: ['#7ef0c2', '#26b586', '#16755e'],
    shards: [
      { points: [[0.1, 0.18], [0.58, 0.08], [0.42, 0.52]], color: '#39db9c', alpha: 0.85 },
      { points: [[0.54, 0.12], [0.92, 0.42], [0.62, 0.64]], color: '#1b9e78', alpha: 0.85 },
      { points: [[0.08, 0.58], [0.44, 0.54], [0.26, 0.92]], color: '#21b884', alpha: 0.85 },
      { points: [[0.44, 0.66], [0.92, 0.62], [0.68, 0.94]], color: '#137d62', alpha: 0.88 },
    ],
    textColor: '#52f2ad',
    barColor: '#52f2ad',
    rimColor: '#30c993',
    emissiveColor: '#1ca675',
    variant: 'android-studio',
  },
  {
    id: 'mps',
    code: 'MPS',
    name: 'MPS',
    tileGradient: ['#8cd4f0', '#2b94b8', '#175d7d'],
    shards: [
      { points: [[0.12, 0.22], [0.6, 0.08], [0.44, 0.52]], color: '#4cb5e8', alpha: 0.9 },
      { points: [[0.54, 0.1], [0.92, 0.36], [0.64, 0.6]], color: '#1db5b8', alpha: 0.9 },
      { points: [[0.08, 0.54], [0.46, 0.5], [0.26, 0.92]], color: '#1c63ab', alpha: 0.9 },
      { points: [[0.4, 0.64], [0.92, 0.58], [0.68, 0.94]], color: '#22c7c2', alpha: 0.92 },
      { points: [[0.24, 0.76], [0.62, 0.72], [0.46, 0.93]], color: '#207ea8', alpha: 0.88 },
    ],
    textColor: '#54ccf2',
    barColor: '#54ccf2',
    rimColor: '#35a9cf',
    emissiveColor: '#1d8eb8',
  },
  {
    id: 'dl',
    code: 'DL',
    name: 'Datalore',
    tileGradient: ['#96ebff', '#28a4f5', '#1567d4'],
    shards: [
      { points: [[0.1, 0.22], [0.6, 0.08], [0.44, 0.52]], color: '#33e0ff', alpha: 0.92 },
      { points: [[0.54, 0.1], [0.92, 0.36], [0.64, 0.62]], color: '#1d96ff', alpha: 0.92 },
      { points: [[0.08, 0.54], [0.44, 0.5], [0.24, 0.92]], color: '#00c8f0', alpha: 0.9 },
      { points: [[0.38, 0.66], [0.92, 0.58], [0.68, 0.94]], color: '#0f5bd4', alpha: 0.94 },
      { points: [[0.22, 0.76], [0.62, 0.72], [0.46, 0.93]], color: '#1da1f2', alpha: 0.88 },
    ],
    textColor: '#66e4ff',
    barColor: '#66e4ff',
    rimColor: '#30aaf5',
    emissiveColor: '#1787e8',
  },
] as const;

export const IDE_TOKEN_BY_ID: Record<IdeTokenId, IdeTokenSpec> = IDE_TOKENS.reduce(
  (acc, token) => {
    acc[token.id] = token;
    return acc;
  },
  {} as Record<IdeTokenId, IdeTokenSpec>,
);

/**
 * Deterministic token lookup for a track coin index or coin ID (e.g. "coin-01" -> IJ, "coin-02" -> PC, ...).
 */
export function getIdeTokenForCoin(indexOrId: number | string): IdeTokenSpec {
  if (typeof indexOrId === 'number') {
    const idx = ((Math.floor(indexOrId) % IDE_TOKENS.length) + IDE_TOKENS.length) % IDE_TOKENS.length;
    return IDE_TOKENS[idx];
  }
  const match = indexOrId.match(/(\d+)$/);
  if (match) {
    const num = Math.max(0, Number.parseInt(match[1], 10) - 1);
    return IDE_TOKENS[num % IDE_TOKENS.length];
  }
  let hash = 0;
  for (let i = 0; i < indexOrId.length; i++) {
    hash = (hash * 31 + indexOrId.charCodeAt(i)) | 0;
  }
  return IDE_TOKENS[Math.abs(hash) % IDE_TOKENS.length];
}

function createRoundedSquareShape(halfSize: number, cornerRadius: number): THREE.Shape {
  const s = new THREE.Shape();
  const r = Math.min(cornerRadius, halfSize * 0.9);
  const w = halfSize;
  s.moveTo(-w + r, -w);
  s.lineTo(w - r, -w);
  s.quadraticCurveTo(w, -w, w, -w + r);
  s.lineTo(w, w - r);
  s.quadraticCurveTo(w, w, w - r, w);
  s.lineTo(-w + r, w);
  s.quadraticCurveTo(-w, w, -w, w - r);
  s.lineTo(-w, -w + r);
  s.quadraticCurveTo(-w, -w, -w + r, -w);
  return s;
}

/**
 * Shared 3D extruded rounded-square beveled glass tile geometry.
 * - Group 0: front & back flat faces with normalized [0..1] UVs (back face horizontally mirrored so text reads correctly on both sides).
 * - Group 1: glossy beveled acrylic edge/rim.
 * Footprint is ~1.52 x 1.52 x 0.44 world units (fits cleanly in a 3x3 cell of CELL_SIZE = 3).
 */
export function createIdeTokenGeometry(): THREE.ExtrudeGeometry {
  const halfSize = 0.67;
  const cornerRadius = 0.21;
  const depth = 0.22;
  const bevelThickness = 0.11;
  const bevelSize = 0.09;

  const shape = createRoundedSquareShape(halfSize, cornerRadius);
  const geom = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 4,
    curveSegments: 10,
  });

  // Center along Z so rotation around Y spins cleanly around the center of thickness
  geom.translate(0, 0, -depth * 0.5);
  geom.computeVertexNormals();

  // Normalize UVs on material group 0 (front & back caps) to [0..1]
  // Mirror U on the back face (normal.z < 0) so IDE letters read left-to-right from both sides
  const pos = geom.getAttribute('position') as THREE.BufferAttribute;
  const norm = geom.getAttribute('normal') as THREE.BufferAttribute;
  const uv = geom.getAttribute('uv') as THREE.BufferAttribute;

  const span = halfSize * 2;
  for (const group of geom.groups) {
    if (group.materialIndex !== 0) {
      continue;
    }
    const end = group.start + group.count;
    for (let i = group.start; i < end; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const nz = norm.getZ(i);

      let u = (x + halfSize) / span;
      const v = (y + halfSize) / span;
      if (nz < 0) {
        u = 1 - u;
      }
      uv.setXY(i, u, v);
    }
  }
  uv.needsUpdate = true;
  return geom;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawAndroidStudioEmblem(ctx: CanvasRenderingContext2D, size: number, spec: IdeTokenSpec): void {
  const boxX = size * 0.21;
  const boxY = size * 0.2;
  const boxW = size * 0.55;
  const boxH = size * 0.52;
  const rad = size * 0.085;

  // Speech-bubble rounded square with bottom-left tail
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
  ctx.shadowBlur = size * 0.06;
  ctx.shadowOffsetY = size * 0.025;
  ctx.fillStyle = '#0a0d12';

  drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, rad);
  ctx.fill();

  // Speech-bubble tail at bottom-left
  ctx.beginPath();
  ctx.moveTo(boxX + size * 0.09, boxY + boxH - size * 0.02);
  ctx.lineTo(boxX + size * 0.04, boxY + boxH + size * 0.11);
  ctx.lineTo(boxX + size * 0.22, boxY + boxH - size * 0.02);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Bold AS lettering
  ctx.save();
  ctx.fillStyle = spec.textColor;
  ctx.font = `800 ${Math.round(size * 0.265)}px "Inter", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(spec.code, boxX + size * 0.075, boxY + size * 0.085);
  ctx.restore();

  // Overlapping emerald circle + white compass 'A' icon in bottom-right
  const cx = size * 0.71;
  const cy = size * 0.72;
  const r = size * 0.165;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
  ctx.shadowBlur = size * 0.045;
  const badgeGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  badgeGrad.addColorStop(0, '#4be6a6');
  badgeGrad.addColorStop(1, '#19946b');
  ctx.fillStyle = badgeGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = size * 0.014;
  ctx.stroke();
  ctx.restore();

  // Compass legs + arc inside the badge
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.032;

  // Pivot ring at top
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.46, r * 0.18, 0, Math.PI * 2);
  ctx.fill();

  // Left & right compass legs
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.06, cy - r * 0.34);
  ctx.lineTo(cx - r * 0.48, cy + r * 0.56);
  ctx.moveTo(cx + r * 0.06, cy - r * 0.34);
  ctx.lineTo(cx + r * 0.48, cy + r * 0.56);
  ctx.stroke();

  // Horizontal curved caliper bar
  ctx.lineWidth = size * 0.024;
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.18, r * 0.54, Math.PI * 0.25, Math.PI * 0.75);
  ctx.stroke();
  ctx.restore();
}

function drawStandardJetBrainsEmblem(
  ctx: CanvasRenderingContext2D,
  size: number,
  spec: IdeTokenSpec,
): void {
  const boxSize = size * 0.57;
  const boxX = (size - boxSize) * 0.5;
  const boxY = (size - boxSize) * 0.5;

  // Crisp JetBrains black inner square with subtle drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
  ctx.shadowBlur = size * 0.065;
  ctx.shadowOffsetY = size * 0.025;
  ctx.fillStyle = '#090b10';
  drawRoundedRectPath(ctx, boxX, boxY, boxSize, boxSize, size * 0.022);
  ctx.fill();
  ctx.restore();

  // Subtle top sheen on the black plate
  const plateSheen = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxSize);
  plateSheen.addColorStop(0, 'rgba(255, 255, 255, 0.09)');
  plateSheen.addColorStop(0.35, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = plateSheen;
  ctx.fillRect(boxX, boxY, boxSize, boxSize);

  // Crisp IDE letters
  const isThreeChar = spec.code.length >= 3;
  const fontSize = Math.round(size * (isThreeChar ? 0.205 : 0.265));
  ctx.save();
  ctx.fillStyle = spec.textColor;
  ctx.font = `800 ${fontSize}px "Inter", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const textX = boxX + (isThreeChar ? size * 0.042 : size * 0.058);
  const textY = boxY + (isThreeChar ? size * 0.092 : size * 0.062);

  if (isThreeChar) {
    // Slightly tighter horizontal scale so MPS sits comfortably inside the square
    ctx.translate(textX, textY);
    ctx.scale(0.92, 1.04);
    ctx.fillText(spec.code, 0, 0);
  } else {
    ctx.fillText(spec.code, textX, textY);
  }
  ctx.restore();

  // Signature JetBrains bottom-left underscore bar
  const barX = boxX + size * 0.064;
  const barY = boxY + boxSize - size * 0.11;
  const barW = size * 0.215;
  const barH = size * 0.036;
  ctx.fillStyle = spec.barColor;
  drawRoundedRectPath(ctx, barX, barY, barW, barH, barH * 0.4);
  ctx.fill();
}

/**
 * Generates a crisp procedural CanvasTexture recreating the glossy 3D JetBrains IDE token face.
 */
export function createIdeTokenTexture(spec: IdeTokenSpec, size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
  const ctx = isJsdom ? null : canvas.getContext('2d');

  if (ctx) {
    // 1. Frosted translucent acrylic tile background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, size, size);
    bgGrad.addColorStop(0, spec.tileGradient[0]);
    bgGrad.addColorStop(0.5, spec.tileGradient[1]);
    bgGrad.addColorStop(1, spec.tileGradient[2]);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // 2. Soft frosted glass haze layer
    const frostGrad = ctx.createRadialGradient(
      size * 0.25,
      size * 0.2,
      size * 0.05,
      size * 0.5,
      size * 0.5,
      size * 0.78,
    );
    frostGrad.addColorStop(0, 'rgba(255, 255, 255, 0.36)');
    frostGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.06)');
    frostGrad.addColorStop(1, 'rgba(8, 12, 24, 0.22)');
    ctx.fillStyle = frostGrad;
    ctx.fillRect(0, 0, size, size);

    // 3. Faceted low-poly geometric shards behind the central emblem
    for (const shard of spec.shards) {
      if (shard.points.length < 3) {
        continue;
      }
      ctx.save();
      ctx.globalAlpha = shard.alpha ?? 0.9;
      ctx.fillStyle = shard.color;
      ctx.beginPath();
      ctx.moveTo(shard.points[0][0] * size, shard.points[0][1] * size);
      for (let i = 1; i < shard.points.length; i++) {
        ctx.lineTo(shard.points[i][0] * size, shard.points[i][1] * size);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 4. Inner glass bevel rim highlight
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = size * 0.022;
    drawRoundedRectPath(ctx, size * 0.03, size * 0.03, size * 0.94, size * 0.94, size * 0.16);
    ctx.stroke();
    ctx.restore();

    // 5. Central JetBrains IDE emblem
    if (spec.variant === 'android-studio') {
      drawAndroidStudioEmblem(ctx, size, spec);
    } else {
      drawStandardJetBrainsEmblem(ctx, size, spec);
    }

    // 6. Subtle top-left glossy specular streak across the acrylic face
    ctx.save();
    const specGrad = ctx.createLinearGradient(0, 0, size * 0.72, size * 0.55);
    specGrad.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
    specGrad.addColorStop(0.4, 'rgba(255, 255, 255, 0.06)');
    specGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = specGrad;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export interface IdeTokenMaterialSet {
  spec: IdeTokenSpec;
  texture: THREE.CanvasTexture;
  faceMaterial: THREE.MeshStandardMaterial;
  rimMaterial: THREE.MeshStandardMaterial;
  /** Ready-to-assign multi-material array for ExtrudeGeometry: [face, rim] */
  materials: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  dispose: () => void;
}

export function createIdeTokenMaterialSet(
  spec: IdeTokenSpec,
  textureSize = 256,
): IdeTokenMaterialSet {
  const texture = createIdeTokenTexture(spec, textureSize);

  const faceMaterial = new THREE.MeshStandardMaterial({
    map: texture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: texture,
    emissiveIntensity: 0.34,
    roughness: 0.2,
    metalness: 0.12,
  });

  const rimMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.rimColor),
    emissive: new THREE.Color(spec.emissiveColor),
    emissiveIntensity: 0.42,
    roughness: 0.16,
    metalness: 0.3,
  });

  return {
    spec,
    texture,
    faceMaterial,
    rimMaterial,
    materials: [faceMaterial, rimMaterial],
    dispose: () => {
      faceMaterial.dispose();
      rimMaterial.dispose();
      texture.dispose();
    },
  };
}

/**
 * Creates a standalone 3D Three.js Mesh for a single JetBrains IDE token.
 * Caller is responsible for disposing geometry/materials/textures when done,
 * or use createIdeTokenPalette() for shared pooled rendering.
 */
export function createIdeTokenMesh(
  id: IdeTokenId,
  options?: { geometry?: THREE.ExtrudeGeometry; textureSize?: number },
): THREE.Mesh {
  const spec = IDE_TOKEN_BY_ID[id];
  const geom = options?.geometry ?? createIdeTokenGeometry();
  const matSet = createIdeTokenMaterialSet(spec, options?.textureSize ?? 256);
  const mesh = new THREE.Mesh(geom, matSet.materials);
  mesh.name = `ide-token-${spec.id}`;
  mesh.userData.ideTokenId = spec.id;
  mesh.userData.ideTokenName = spec.name;
  return mesh;
}

export interface IdeTokenPalette {
  geometry: THREE.ExtrudeGeometry;
  sets: readonly IdeTokenMaterialSet[];
  byId: Record<IdeTokenId, IdeTokenMaterialSet>;
  getMaterialsForCoin: (indexOrId: number | string) => [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  dispose: () => void;
}

/**
 * Creates 1 shared 3D geometry + all 13 IDE token material sets for zero-allocation pooled rendering.
 */
export function createIdeTokenPalette(textureSize = 256): IdeTokenPalette {
  const geometry = createIdeTokenGeometry();
  const sets = IDE_TOKENS.map((spec) => createIdeTokenMaterialSet(spec, textureSize));
  const byId = sets.reduce((acc, set) => {
    acc[set.spec.id] = set;
    return acc;
  }, {} as Record<IdeTokenId, IdeTokenMaterialSet>);

  return {
    geometry,
    sets,
    byId,
    getMaterialsForCoin: (indexOrId) => {
      const spec = getIdeTokenForCoin(indexOrId);
      return byId[spec.id].materials;
    },
    dispose: () => {
      geometry.dispose();
      for (const set of sets) {
        set.dispose();
      }
    },
  };
}

export interface DoubleTokenModel {
  group: THREE.Group;
  core: THREE.Mesh;
  ring: THREE.Group;
  dispose: () => void;
}

const DOUBLE_TOKEN_SHARDS: readonly IdeTokenShard[] = [
  { points: [[0.08, 0.18], [0.6, 0.06], [0.4, 0.52]], color: '#ffe14d', alpha: 0.94 },
  { points: [[0.52, 0.08], [0.94, 0.34], [0.62, 0.6]], color: '#ff4da6', alpha: 0.86 },
  { points: [[0.06, 0.54], [0.46, 0.48], [0.24, 0.94]], color: '#2ce6ff', alpha: 0.84 },
  { points: [[0.42, 0.62], [0.94, 0.58], [0.7, 0.94]], color: '#ff9a1f', alpha: 0.95 },
  { points: [[0.22, 0.76], [0.64, 0.7], [0.48, 0.95]], color: '#fff07a', alpha: 0.9 },
];

function drawFourPointSparkle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  const inner = r * 0.28;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + inner, cy - inner, cx + r, cy);
  ctx.quadraticCurveTo(cx + inner, cy + inner, cx, cy + r);
  ctx.quadraticCurveTo(cx - inner, cy + inner, cx - r, cy);
  ctx.quadraticCurveTo(cx - inner, cy - inner, cx, cy - r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Generates the glossy golden-holographic 2X multiplier token face texture.
 */
export function createDoubleTokenTexture(size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
  const ctx = isJsdom ? null : canvas.getContext('2d');

  if (ctx) {
    // 1. Radiant gold-to-amber-to-magenta holographic base
    const bgGrad = ctx.createLinearGradient(0, 0, size, size);
    bgGrad.addColorStop(0, '#fff4ad');
    bgGrad.addColorStop(0.45, '#ffc837');
    bgGrad.addColorStop(1, '#ff6a3d');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // 2. Frosted radial sheen
    const frostGrad = ctx.createRadialGradient(
      size * 0.25,
      size * 0.2,
      size * 0.04,
      size * 0.5,
      size * 0.5,
      size * 0.78,
    );
    frostGrad.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
    frostGrad.addColorStop(0.55, 'rgba(255, 255, 255, 0.08)');
    frostGrad.addColorStop(1, 'rgba(20, 10, 0, 0.24)');
    ctx.fillStyle = frostGrad;
    ctx.fillRect(0, 0, size, size);

    // 3. Holographic prism shards behind the central emblem
    for (const shard of DOUBLE_TOKEN_SHARDS) {
      ctx.save();
      ctx.globalAlpha = shard.alpha ?? 0.9;
      ctx.fillStyle = shard.color;
      ctx.beginPath();
      ctx.moveTo(shard.points[0][0] * size, shard.points[0][1] * size);
      for (let i = 1; i < shard.points.length; i++) {
        ctx.lineTo(shard.points[i][0] * size, shard.points[i][1] * size);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 4. Inner glass bevel rim highlight
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 248, 210, 0.72)';
    ctx.lineWidth = size * 0.024;
    drawRoundedRectPath(ctx, size * 0.03, size * 0.03, size * 0.94, size * 0.94, size * 0.16);
    ctx.stroke();
    ctx.restore();

    // 5. Central obsidian JetBrains plate with metallic gold border
    const boxSize = size * 0.6;
    const boxX = (size - boxSize) * 0.5;
    const boxY = (size - boxSize) * 0.5;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
    ctx.shadowBlur = size * 0.07;
    ctx.shadowOffsetY = size * 0.024;
    ctx.fillStyle = '#090b10';
    drawRoundedRectPath(ctx, boxX, boxY, boxSize, boxSize, size * 0.045);
    ctx.fill();
    ctx.restore();

    // Gold border on the black plate
    ctx.save();
    const borderGrad = ctx.createLinearGradient(boxX, boxY, boxX + boxSize, boxY + boxSize);
    borderGrad.addColorStop(0, '#fff3a8');
    borderGrad.addColorStop(0.5, '#ffd038');
    borderGrad.addColorStop(1, '#ff8f1f');
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = size * 0.022;
    drawRoundedRectPath(ctx, boxX, boxY, boxSize, boxSize, size * 0.045);
    ctx.stroke();
    ctx.restore();

    // 6. Bold metallic-gold "2X" emblem
    ctx.save();
    const textGrad = ctx.createLinearGradient(0, boxY + size * 0.06, 0, boxY + size * 0.42);
    textGrad.addColorStop(0, '#fffbe0');
    textGrad.addColorStop(0.5, '#ffd84d');
    textGrad.addColorStop(1, '#ff9824');
    ctx.fillStyle = textGrad;
    ctx.shadowColor = 'rgba(255, 200, 40, 0.55)';
    ctx.shadowBlur = size * 0.04;
    ctx.font = `900 ${Math.round(size * 0.3)}px "Inter", "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('2X', size * 0.5, boxY + boxSize * 0.42);
    ctx.restore();

    // 7. Twin golden underscore bars (symbolizing 2x doubling)
    const barW = size * 0.36;
    const barH = size * 0.032;
    const barX = (size - barW) * 0.5;
    const barY1 = boxY + boxSize - size * 0.145;
    const barY2 = barY1 + size * 0.052;
    ctx.fillStyle = '#ffd84d';
    drawRoundedRectPath(ctx, barX, barY1, barW, barH, barH * 0.45);
    ctx.fill();
    ctx.fillStyle = '#2ce6ff';
    drawRoundedRectPath(ctx, barX + size * 0.04, barY2, barW - size * 0.08, barH * 0.85, barH * 0.45);
    ctx.fill();

    // 8. Corner sparkles + diagonal acrylic sheen
    drawFourPointSparkle(ctx, size * 0.14, size * 0.14, size * 0.065, '#ffffff');
    drawFourPointSparkle(ctx, size * 0.86, size * 0.84, size * 0.055, '#fff5b5');

    ctx.save();
    const specGrad = ctx.createLinearGradient(0, 0, size * 0.72, size * 0.55);
    specGrad.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
    specGrad.addColorStop(0.4, 'rgba(255, 255, 255, 0.07)');
    specGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = specGrad;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Creates a standalone glossy 3D "2X" Double-Tokens power-up model:
 * beveled golden-holographic JetBrains-style tile + tilted glowing orbital ring + 4 floating diamond sparkles.
 */
export function createDoubleTokenModel(options?: {
  geometry?: THREE.ExtrudeGeometry;
  textureSize?: number;
}): DoubleTokenModel {
  const ownsGeometry = !options?.geometry;
  const coreGeom = options?.geometry ?? createIdeTokenGeometry();
  const texture = createDoubleTokenTexture(options?.textureSize ?? 256);

  const faceMat = new THREE.MeshStandardMaterial({
    map: texture,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: texture,
    emissiveIntensity: 0.42,
    roughness: 0.16,
    metalness: 0.25,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffd447'),
    emissive: new THREE.Color('#ff9a1f'),
    emissiveIntensity: 0.55,
    roughness: 0.14,
    metalness: 0.75,
  });

  const core = new THREE.Mesh(coreGeom, [faceMat, rimMat]);
  core.name = 'powerup-token-2x-core';
  core.scale.setScalar(1.08);

  // Tilted orbital energy ring + 4 diamond sparkles
  const ring = new THREE.Group();
  ring.name = 'powerup-token-2x-orbit';
  ring.rotation.set(Math.PI * 0.22, 0, Math.PI * 0.12);

  const torusGeom = new THREE.TorusGeometry(1.16, 0.052, 10, 36);
  const torusMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffe066'),
    emissive: new THREE.Color('#ffae19'),
    emissiveIntensity: 0.75,
    roughness: 0.18,
    metalness: 0.7,
  });
  const torusMesh = new THREE.Mesh(torusGeom, torusMat);
  torusMesh.name = 'powerup-token-2x-ring';
  ring.add(torusMesh);

  const sparkGeom = new THREE.OctahedronGeometry(0.115, 0);
  const sparkMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#5ef2ff'),
    emissive: new THREE.Color('#22e5ff'),
    emissiveIntensity: 0.85,
    roughness: 0.12,
    metalness: 0.5,
  });

  const orbitRadius = 1.16;
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const spark = new THREE.Mesh(sparkGeom, sparkMat);
    spark.position.set(Math.cos(angle) * orbitRadius, Math.sin(angle) * orbitRadius, 0);
    spark.rotation.set(0.4, 0.4, angle);
    spark.name = `powerup-token-2x-spark-${i + 1}`;
    ring.add(spark);
  }

  const group = new THREE.Group();
  group.name = 'powerup-token-2x';
  group.userData.powerup = 'double-tokens';
  group.add(core, ring);

  return {
    group,
    core,
    ring,
    dispose: () => {
      if (ownsGeometry) {
        coreGeom.dispose();
      }
      torusGeom.dispose();
      sparkGeom.dispose();
      faceMat.dispose();
      rimMat.dispose();
      torusMat.dispose();
      sparkMat.dispose();
      texture.dispose();
    },
  };
}

