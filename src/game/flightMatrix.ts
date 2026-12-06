import * as THREE from 'three';
import { CELL_SIZE } from '../../shared/constants';
import type { GridCol, GridLevel, Theme } from '../../shared/types';
import { cellToWorld, type SimSnapshot } from './simulation';

const HALF_GRID = CELL_SIZE * 1.5; // 4.5
const MATRIX_PLANE_SIZE = CELL_SIZE * 3 + 0.44; // 9.44 (margin for outer corner glow)
const MATRIX_PLANE_Z_OFFSET = -0.45; // sits cleanly between cockpit and nose, clear of tail/wings

const RAIL_BACK_Z = 4;
const RAIL_FRONT_Z = -190;

const AIM_START_Z = -0.5;
const AIM_END_Z = -26;
const AIM_RETICLE_Z = -15.5;
const AIM_CELL_HALF = 1.32;

const GATE_SPACING = 32;
const GATE_COUNT = 7;

// Visual layer toggles (kept modular so individual layers can be re-enabled anytime)
const SHOW_MATRIX_PLANE = false;
const SHOW_ACTIVE_CELL_BOX = false;
const SHOW_CORRIDOR_RAILS = false;
const SHOW_DEPTH_GATES = false;
const SHOW_TRAJECTORY = true;

export interface BiomeMatrixTarget {
  setBiomeStyle(color: THREE.Color, opacity: number, nightWeight: number): void;
}

/**
 * Maps a continuous simulation coordinate (x or y) to its nearest discrete 3x3 index (0..2).
 * Matches physical cell occupancy: hit radius (1.2) is strictly inside each cell's ±1.5 span.
 */
export function nearestCellIndex(worldCoord: number): GridCol {
  return THREE.MathUtils.clamp(Math.round(worldCoord / CELL_SIZE) + 1, 0, 2) as GridCol;
}

// ---- GLSL Shaders (WebGL1 / GLSL ES 1.00 compatible, zero extensions required) ----

const MATRIX_PLANE_VERT = /* glsl */ `
varying vec2 vLocalPos;
void main() {
  vLocalPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const MATRIX_PLANE_FRAG = /* glsl */ `
uniform vec2 uActivePos;
uniform vec2 uPlanePos;
uniform float uSwitchPulse;
uniform vec3 uThemeA;
uniform vec3 uThemeB;
uniform vec3 uGridColor;
uniform float uGridOpacity;
uniform float uNightWeight;
uniform float uTime;
uniform vec3 uStateTint;
uniform float uStateMix;
uniform float uMagnetPulse;
uniform float uShowActive;

varying vec2 vLocalPos;

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

void main() {
  vec2 p = vLocalPos;
  vec2 ap = abs(p);

  float dOuter = sdRoundedBox(p, vec2(4.5), 0.24);
  float inGrid = 1.0 - smoothstep(-0.02, 0.04, dOuter);

  // Proximity spotlight centered on the plane makes the 3x3 matrix feel alive without visual noise
  float planeDist = length(p - uPlanePos);
  float prox = 1.0 - smoothstep(1.9, 7.6, planeDist);

  // 1. Subtle 3x3 inner dividers (x = ±1.5, y = ±1.5)
  float dInnerX = abs(ap.x - 1.5);
  float dInnerY = abs(ap.y - 1.5);
  float innerLineX = (1.0 - smoothstep(0.015, 0.046, dInnerX)) * inGrid;
  float innerLineY = (1.0 - smoothstep(0.015, 0.046, dInnerY)) * inGrid;
  float innerLines = max(innerLineX, innerLineY);

  // 2. Crisp '+' crosshair nodes at the 4 interior grid intersections (±1.5, ±1.5)
  vec2 np = ap - vec2(1.5);
  float crossH = (1.0 - smoothstep(0.018, 0.044, abs(np.y))) * (1.0 - smoothstep(0.22, 0.28, abs(np.x)));
  float crossV = (1.0 - smoothstep(0.018, 0.044, abs(np.x))) * (1.0 - smoothstep(0.22, 0.28, abs(np.y)));
  float crossNodes = max(crossH, crossV);

  // 3. Clean rounded outer frame + slightly stronger L-brackets at the 4 outer corners
  float outerLine = 1.0 - smoothstep(0.016, 0.048, abs(dOuter));
  float outerCornerZone = smoothstep(3.52, 3.68, ap.x) * smoothstep(3.52, 3.68, ap.y);
  float outerCorners = (1.0 - smoothstep(0.036, 0.082, abs(dOuter))) * outerCornerZone;

  // 4. Delicate diamond center markers inside the 8 inactive cells for instant spatial orientation
  vec2 cellCenter = clamp(floor((p + vec2(4.5)) / 3.0) * 3.0 - vec2(3.0), vec2(-3.0), vec2(3.0));
  vec2 localC = p - cellCenter;
  float dDiamond = abs(localC.x) + abs(localC.y);
  float awayFromActive = smoothstep(0.85, 1.75, length(p - uActivePos));
  float centerDots = (1.0 - smoothstep(0.065, 0.12, dDiamond)) * inGrid * awayFromActive;

  // Base grid opacity & color (adapts across bright Forest/Desert and dark sunset/City)
  float baseScale = uGridOpacity;
  float gridAlpha =
    innerLines * baseScale * (0.42 + 0.58 * prox) +
    outerLine * baseScale * (0.62 + 0.38 * prox) +
    crossNodes * baseScale * (1.15 + 0.45 * prox) +
    outerCorners * baseScale * 1.45 +
    centerDots * baseScale * (0.55 + 0.35 * prox);

  float outerGradT = clamp((p.x - p.y) / 9.0 + 0.5, 0.0, 1.0);
  vec3 themeOuter = mix(uThemeA, uThemeB, outerGradT);

  // Subtle magenta rim glow around full 3x3 boundary when track magnet is active
  float magnetGlow = (outerLine + outerCorners * 0.6) * uMagnetPulse * (0.45 + 0.25 * sin(uTime * 8.0));
  vec3 gridCol = mix(uGridColor, themeOuter, outerCorners * (0.28 + 0.52 * uNightWeight));
  gridCol = mix(gridCol, vec3(0.91, 0.48, 0.98), clamp(magnetGlow * 1.4, 0.0, 1.0));
  gridAlpha = clamp(gridAlpha + magnetGlow * 0.48, 0.0, 0.72);

  // Layer composition (over operator in premultiplied style)
  vec3 col = gridCol;
  float alpha = gridAlpha;

  // 5. Hero Active Cell Spotlight (rounded reticle + luminous IDE-gradient corner brackets)
  if (uShowActive > 0.01) {
    vec2 q = p - uActivePos;
    vec2 aq = abs(q);
    float breath = 0.5 + 0.5 * sin(uTime * 3.8);
    float cellHalf = 1.37 + uSwitchPulse * 0.07;
    float dCell = sdRoundedBox(q, vec2(cellHalf), 0.24);

    float gradT = clamp((q.x - q.y) / 2.75 + 0.5, 0.0, 1.0);
    vec3 activeCol = mix(uThemeA, uThemeB, gradT);
    activeCol = mix(activeCol, uStateTint, uStateMix);

    // Subtle dark backing rim in bright daytime biomes so vibrant IDE accent colors stay razor-clear
    float dayFactor = 1.0 - uNightWeight * 0.85;
    float backingMask = (1.0 - smoothstep(0.03, 0.16, abs(dCell))) * dayFactor * 0.34 * uShowActive;
    vec3 backingCol = vec3(0.04, 0.07, 0.14);
    col = mix(col, backingCol, backingMask);
    alpha = clamp(alpha + backingMask * (1.0 - alpha), 0.0, 0.95);

    // Translucent inner rim glow (clear in center so the airplane is 100% unobstructed)
    float insideCell = 1.0 - smoothstep(-0.02, 0.03, dCell);
    float innerRim = insideCell * exp(min(0.0, dCell) * 3.8);
    float outerBloom = (1.0 - insideCell) * exp(-max(0.0, dCell) * 5.2) * (0.24 + 0.26 * uSwitchPulse);

    // Crisp continuous border + thicker bright corner brackets + edge midpoint ticks
    float cellBorder = 1.0 - smoothstep(0.020, 0.056, abs(dCell));
    float cornerZone = smoothstep(cellHalf - 0.62, cellHalf - 0.46, aq.x)
                     * smoothstep(cellHalf - 0.62, cellHalf - 0.46, aq.y);
    float cellCorners = (1.0 - smoothstep(0.044, 0.094, abs(dCell))) * cornerZone;

    float tickX = (1.0 - smoothstep(0.020, 0.046, aq.x)) * (1.0 - smoothstep(0.08, 0.13, abs(aq.y - cellHalf)));
    float tickY = (1.0 - smoothstep(0.020, 0.046, aq.y)) * (1.0 - smoothstep(0.08, 0.13, abs(aq.x - cellHalf)));
    float midTicks = max(tickX, tickY);

    float rimAlpha = (innerRim * (0.17 + 0.05 * breath + 0.14 * uSwitchPulse) + outerBloom * 0.55) * uShowActive;
    float strokeAlpha = clamp(
      (cellBorder * 0.72 + cellCorners * 0.95 + midTicks * 0.65) * (0.92 + 0.08 * breath + 0.2 * uSwitchPulse),
      0.0,
      0.96
    ) * uShowActive;

    // Blend soft rim tint
    col = mix(col, activeCol, clamp(rimAlpha * 1.4, 0.0, 1.0));
    alpha = clamp(alpha + rimAlpha * (1.0 - alpha), 0.0, 0.95);

    // Blend crisp glowing border & hot white-tinted corner brackets
    vec3 brightCore = mix(activeCol, vec3(1.0), clamp(cellCorners * 0.48 + midTicks * 0.35 + uSwitchPulse * 0.28, 0.0, 0.78));
    col = mix(col, brightCore, strokeAlpha);
    alpha = clamp(alpha + strokeAlpha * (1.0 - alpha), 0.0, 0.98);
  }

  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

const AIM_LANE_VERT = /* glsl */ `
attribute float aDepthT;
attribute float aGradT;
attribute float aReticle;

varying float vDepthT;
varying float vGradT;
varying float vReticle;

void main() {
  vDepthT = aDepthT;
  vGradT = aGradT;
  vReticle = aReticle;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const AIM_LANE_FRAG = /* glsl */ `
uniform vec3 uThemeA;
uniform vec3 uThemeB;
uniform vec3 uStateTint;
uniform float uStateMix;
uniform float uNightWeight;
uniform float uTime;
uniform float uSwitchPulse;

varying float vDepthT;
varying float vGradT;
varying float vReticle;

void main() {
  vec3 col = mix(uThemeA, uThemeB, vGradT);
  col = mix(col, uStateTint, uStateMix);
  // Subtle lift toward white on the forward target reticle so it pops against every sky
  col = mix(col, vec3(1.0), vReticle * (0.34 - 0.1 * uNightWeight) + uSwitchPulse * 0.2);

  float beamFade = smoothstep(0.0, 0.08, vDepthT) * pow(max(0.0001, 1.0 - vDepthT), 1.65);
  float wave = 0.78 + 0.22 * sin(vDepthT * 13.0 - uTime * 9.0);
  float beamAlpha = beamFade * wave * (0.32 + 0.14 * uNightWeight + 0.14 * uSwitchPulse);

  float reticleAlpha = (0.34 + 0.16 * uNightWeight + 0.18 * uSwitchPulse);
  float alpha = mix(beamAlpha, reticleAlpha, vReticle);

  if (alpha < 0.005) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

const CORRIDOR_RAIL_VERT = /* glsl */ `
attribute float aAlongZ;
attribute float aWeight;

varying float vAlongZ;
varying float vWeight;

void main() {
  vAlongZ = aAlongZ;
  vWeight = aWeight;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CORRIDOR_RAIL_FRAG = /* glsl */ `
uniform vec3 uGridColor;
uniform vec3 uThemeB;
uniform float uGridOpacity;
uniform float uNightWeight;
uniform float uTrackSimZ;

varying float vAlongZ;
varying float vWeight;

void main() {
  float nearFade = smoothstep(-2.0, 9.0, vAlongZ);
  float farFade = 1.0 - smoothstep(75.0, 178.0, vAlongZ);

  // Speed-synchronized forward dashes flowing smoothly along the outer rails
  float dashPhase = fract((vAlongZ + uTrackSimZ) / 16.0);
  float dashPulse = 0.68 + 0.32 * smoothstep(0.76, 0.90, dashPhase) * (1.0 - smoothstep(0.92, 1.0, dashPhase));

  vec3 col = mix(uGridColor, uThemeB, uNightWeight * 0.35 * vWeight);
  float alpha = nearFade * farFade * dashPulse * uGridOpacity * 0.85 * vWeight;

  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

const DEPTH_GATE_VERT = /* glsl */ `
attribute float aAccent;

uniform float uPlaneSceneZ;

varying float vAheadDist;
varying float vAccent;
varying float vGradT;

void main() {
  vAccent = aAccent;
  vGradT = clamp((position.x - position.y) / 9.0 + 0.5, 0.0, 1.0);
  #ifdef USE_INSTANCING
    vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
  #else
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
  #endif
  vAheadDist = uPlaneSceneZ - worldPos.z;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const DEPTH_GATE_FRAG = /* glsl */ `
uniform vec3 uGridColor;
uniform vec3 uThemeA;
uniform vec3 uThemeB;
uniform float uGridOpacity;
uniform float uNightWeight;

varying float vAheadDist;
varying float vAccent;
varying float vGradT;

void main() {
  float nearFade = smoothstep(5.0, 22.0, vAheadDist);
  float farFade = 1.0 - smoothstep(95.0, 185.0, vAheadDist);
  float distFade = nearFade * farFade;

  vec3 themeCol = mix(uThemeA, uThemeB, vGradT);
  float themeMix = vAccent * (0.22 + 0.56 * uNightWeight);
  vec3 col = mix(uGridColor, themeCol, themeMix);

  float accentBoost = 0.72 + vAccent * 0.92;
  float alpha = distFade * uGridOpacity * accentBoost;

  if (alpha < 0.004) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

// ---- Lightweight Procedural Quad Geometry Builders ----

function pushXyQuad(
  positions: number[],
  accents: number[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
  accent: number,
): void {
  positions.push(
    x0, y0, z,
    x1, y0, z,
    x1, y1, z,
    x0, y0, z,
    x1, y1, z,
    x0, y1, z,
  );
  accents.push(accent, accent, accent, accent, accent, accent);
}

function buildDepthGateGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const accents: number[] = [];
  const h = HALF_GRID;
  const div = CELL_SIZE * 0.5; // 1.5
  const frameT = 0.024; // half-thickness of outer frame (~0.048 total)
  const cornerT = 0.052; // half-thickness of corner L-brackets
  const cornerLen = 1.12;
  const tickT = 0.028;
  const tickLen = 0.44;
  const crossT = 0.022;
  const crossHalf = 0.27;

  // 1. Subtle outer perimeter frame
  pushXyQuad(positions, accents, -h, h - frameT, h, h + frameT, 0, 0.15);
  pushXyQuad(positions, accents, -h, -h - frameT, h, -h + frameT, 0, 0.15);
  pushXyQuad(positions, accents, -h - frameT, -h, -h + frameT, h, 0, 0.15);
  pushXyQuad(positions, accents, h - frameT, -h, h + frameT, h, 0, 0.15);

  // 2. Bold accented L-brackets at the 4 outer corners
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = sx * h;
      const cy = sy * h;
      const hx0 = sx < 0 ? cx - cornerT : cx - cornerLen;
      const hx1 = sx < 0 ? cx + cornerLen : cx + cornerT;
      pushXyQuad(positions, accents, hx0, cy - cornerT, hx1, cy + cornerT, 0, 1.0);

      const vy0 = sy < 0 ? cy - cornerT : cy - cornerLen;
      const vy1 = sy < 0 ? cy + cornerLen : cy + cornerT;
      pushXyQuad(positions, accents, cx - cornerT, vy0, cx + cornerT, vy1, 0, 1.0);
    }
  }

  // 3. Perimeter 3x3 division ticks (inward from ±1.5 along all 4 outer sides)
  for (const s of [-1, 1]) {
    const pos = s * div;
    // Top & bottom edge ticks
    pushXyQuad(positions, accents, pos - tickT, h - tickLen, pos + tickT, h, 0, 0.72);
    pushXyQuad(positions, accents, pos - tickT, -h, pos + tickT, -h + tickLen, 0, 0.72);
    // Left & right edge ticks
    pushXyQuad(positions, accents, -h, pos - tickT, -h + tickLen, pos + tickT, 0, 0.72);
    pushXyQuad(positions, accents, h - tickLen, pos - tickT, h, pos + tickT, 0, 0.72);
  }

  // 4. Four minimal '+' crosshair markers at interior 3x3 intersections (±1.5, ±1.5)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const ix = sx * div;
      const iy = sy * div;
      pushXyQuad(positions, accents, ix - crossHalf, iy - crossT, ix + crossHalf, iy + crossT, 0, 0.58);
      pushXyQuad(positions, accents, ix - crossT, iy - crossHalf, ix + crossT, iy + crossHalf, 0, 0.58);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('aAccent', new THREE.Float32BufferAttribute(accents, 1));
  return geom;
}

function pushLongitudinalRibbon(
  positions: number[],
  alongZ: number[],
  weights: number[],
  cx: number,
  cy: number,
  nx: number,
  ny: number,
  halfWidth: number,
  zStart: number,
  zEnd: number,
  weight: number,
): void {
  const dx = nx * halfWidth;
  const dy = ny * halfWidth;
  const a0 = -zStart;
  const a1 = -zEnd;

  positions.push(
    cx - dx, cy - dy, zStart,
    cx + dx, cy + dy, zStart,
    cx + dx, cy + dy, zEnd,
    cx - dx, cy - dy, zStart,
    cx + dx, cy + dy, zEnd,
    cx - dx, cy - dy, zEnd,
  );
  alongZ.push(a0, a0, a1, a0, a1, a1);
  weights.push(weight, weight, weight, weight, weight, weight);
}

function buildCorridorRailsGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const alongZ: number[] = [];
  const weights: number[] = [];
  const h = HALF_GRID;
  const div = CELL_SIZE * 0.5;

  // 4 outer corner rails (crossed-X thin ribbons so they stay crisp from every angle)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = sx * h;
      const cy = sy * h;
      pushLongitudinalRibbon(positions, alongZ, weights, cx, cy, 1, 0, 0.028, RAIL_BACK_Z, RAIL_FRONT_Z, 1.0);
      pushLongitudinalRibbon(positions, alongZ, weights, cx, cy, 0, 1, 0.028, RAIL_BACK_Z, RAIL_FRONT_Z, 1.0);
    }
  }

  // 2 subtle floor lane-divider strips at (±1.5, -4.5) to anchor the 3 columns visually
  for (const sx of [-1, 1]) {
    pushLongitudinalRibbon(positions, alongZ, weights, sx * div, -h, 1, 0, 0.022, RAIL_BACK_Z, RAIL_FRONT_Z, 0.58);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('aAlongZ', new THREE.Float32BufferAttribute(alongZ, 1));
  geom.setAttribute('aWeight', new THREE.Float32BufferAttribute(weights, 1));
  return geom;
}

function buildAimLaneGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const depthT: number[] = [];
  const gradT: number[] = [];
  const reticle: number[] = [];

  const h = AIM_CELL_HALF;
  const halfW = 0.022;
  const lenZ = AIM_START_Z - AIM_END_Z;

  // 4 forward corner aim beams (crossed-X thin ribbons from active cell corners)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = sx * h;
      const cy = sy * h;
      const g = THREE.MathUtils.clamp((cx - cy) / (h * 2.1) + 0.5, 0, 1);

      for (const [nx, ny] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const dx = nx * halfW;
        const dy = ny * halfW;
        positions.push(
          cx - dx, cy - dy, AIM_START_Z,
          cx + dx, cy + dy, AIM_START_Z,
          cx + dx, cy + dy, AIM_END_Z,
          cx - dx, cy - dy, AIM_START_Z,
          cx + dx, cy + dy, AIM_END_Z,
          cx - dx, cy - dy, AIM_END_Z,
        );
        depthT.push(0, 0, 1, 0, 1, 1);
        gradT.push(g, g, g, g, g, g);
        reticle.push(0, 0, 0, 0, 0, 0);
      }
    }
  }

  // Projected forward corner reticle at AIM_RETICLE_Z so the player can line up obstacles & tokens
  const retH = 1.28;
  const retArm = 0.46;
  const retT = 0.03;
  const retDepth = (AIM_START_Z - AIM_RETICLE_Z) / lenZ;

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const cx = sx * retH;
      const cy = sy * retH;
      const g = THREE.MathUtils.clamp((cx - cy) / (retH * 2.1) + 0.5, 0, 1);

      const hx0 = sx < 0 ? cx - retT : cx - retArm;
      const hx1 = sx < 0 ? cx + retArm : cx + retT;
      positions.push(
        hx0, cy - retT, AIM_RETICLE_Z,
        hx1, cy - retT, AIM_RETICLE_Z,
        hx1, cy + retT, AIM_RETICLE_Z,
        hx0, cy - retT, AIM_RETICLE_Z,
        hx1, cy + retT, AIM_RETICLE_Z,
        hx0, cy + retT, AIM_RETICLE_Z,
      );
      depthT.push(retDepth, retDepth, retDepth, retDepth, retDepth, retDepth);
      gradT.push(g, g, g, g, g, g);
      reticle.push(1, 1, 1, 1, 1, 1);

      const vy0 = sy < 0 ? cy - retT : cy - retArm;
      const vy1 = sy < 0 ? cy + retArm : cy + retT;
      positions.push(
        cx - retT, vy0, AIM_RETICLE_Z,
        cx + retT, vy0, AIM_RETICLE_Z,
        cx + retT, vy1, AIM_RETICLE_Z,
        cx - retT, vy0, AIM_RETICLE_Z,
        cx + retT, vy1, AIM_RETICLE_Z,
        cx - retT, vy1, AIM_RETICLE_Z,
      );
      depthT.push(retDepth, retDepth, retDepth, retDepth, retDepth, retDepth);
      gradT.push(g, g, g, g, g, g);
      reticle.push(1, 1, 1, 1, 1, 1);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('aDepthT', new THREE.Float32BufferAttribute(depthT, 1));
  geom.setAttribute('aGradT', new THREE.Float32BufferAttribute(gradT, 1));
  geom.setAttribute('aReticle', new THREE.Float32BufferAttribute(reticle, 1));
  return geom;
}

/**
 * Sleek holographic 3x3 flight corridor matrix:
 *  - Plane-local SDF 3x3 matrix plane with glowing IDE-gradient active cell spotlight
 *  - Forward corner aim beams + projected lane reticle for precise obstacle/coin alignment
 *  - Distance-faded outer corridor rails with speed-synced flow dashes
 *  - GPU-instanced open holographic depth gates (4 draw calls total, zero per-frame allocations)
 */
export class FlightMatrix implements BiomeMatrixTarget {
  private readonly scene: THREE.Scene;
  private readonly trackLengthZ: number;

  private readonly matrixPlane: THREE.Mesh;
  private readonly aimLaneMesh: THREE.Mesh;
  private readonly corridorRails: THREE.Mesh;
  private readonly depthGates: THREE.InstancedMesh;

  private readonly matrixUniforms: {
    uActivePos: { value: THREE.Vector2 };
    uPlanePos: { value: THREE.Vector2 };
    uSwitchPulse: { value: number };
    uThemeA: { value: THREE.Color };
    uThemeB: { value: THREE.Color };
    uGridColor: { value: THREE.Color };
    uGridOpacity: { value: number };
    uNightWeight: { value: number };
    uTime: { value: number };
    uStateTint: { value: THREE.Color };
    uStateMix: { value: number };
    uMagnetPulse: { value: number };
    uShowActive: { value: number };
  };

  private readonly aimUniforms: {
    uThemeA: { value: THREE.Color };
    uThemeB: { value: THREE.Color };
    uStateTint: { value: THREE.Color };
    uStateMix: { value: number };
    uNightWeight: { value: number };
    uTime: { value: number };
    uSwitchPulse: { value: number };
  };

  private readonly railUniforms: {
    uGridColor: { value: THREE.Color };
    uThemeB: { value: THREE.Color };
    uGridOpacity: { value: number };
    uNightWeight: { value: number };
    uTrackSimZ: { value: number };
  };

  private readonly gateUniforms: {
    uPlaneSceneZ: { value: number };
    uGridColor: { value: THREE.Color };
    uThemeA: { value: THREE.Color };
    uThemeB: { value: THREE.Color };
    uGridOpacity: { value: number };
    uNightWeight: { value: number };
  };

  private readonly disposableGeoms: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];

  // Reusable scratch objects (zero per-frame allocations)
  private readonly gateMatrix = new THREE.Matrix4();
  private readonly colorGold = new THREE.Color(0xfacc15);
  private readonly colorDanger = new THREE.Color(0xff3b5c);
  private readonly colorMagnet = new THREE.Color(0xe879f9);
  private readonly colorBoost = new THREE.Color(0x22e5ff);

  private activeCol: GridCol = 1;
  private activeLevel: GridLevel = 1;
  private smoothActiveX = 0;
  private smoothActiveY = 0;
  private activeInitialized = false;
  private switchPulse = 0;
  private disposed = false;

  constructor(scene: THREE.Scene, trackLengthZ: number, theme: Theme) {
    this.scene = scene;
    this.trackLengthZ = trackLengthZ;

    const themeA = new THREE.Color(theme.gradient[0] ?? theme.accent);
    const themeB = new THREE.Color(theme.gradient[1] ?? theme.accent);
    const defaultGridColor = new THREE.Color(0x0f172a);

    // 1. Plane-local holographic 3x3 matrix + active cell spotlight
    this.matrixUniforms = {
      uActivePos: { value: new THREE.Vector2(0, 0) },
      uPlanePos: { value: new THREE.Vector2(0, 0) },
      uSwitchPulse: { value: 0 },
      uThemeA: { value: themeA.clone() },
      uThemeB: { value: themeB.clone() },
      uGridColor: { value: defaultGridColor.clone() },
      uGridOpacity: { value: 0.24 },
      uNightWeight: { value: 0 },
      uTime: { value: 0 },
      uStateTint: { value: themeA.clone() },
      uStateMix: { value: 0 },
      uMagnetPulse: { value: 0 },
      uShowActive: { value: 1 },
    };

    const matrixGeom = new THREE.PlaneGeometry(MATRIX_PLANE_SIZE, MATRIX_PLANE_SIZE);
    const matrixMat = new THREE.ShaderMaterial({
      vertexShader: MATRIX_PLANE_VERT,
      fragmentShader: MATRIX_PLANE_FRAG,
      uniforms: this.matrixUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.matrixPlane = new THREE.Mesh(matrixGeom, matrixMat);
    this.matrixPlane.renderOrder = 2;
    this.matrixPlane.frustumCulled = false;
    this.matrixPlane.visible = SHOW_MATRIX_PLANE;
    this.scene.add(this.matrixPlane);

    // 2. Active lane forward projection beams + projected reticle
    this.aimUniforms = {
      uThemeA: { value: themeA.clone() },
      uThemeB: { value: themeB.clone() },
      uStateTint: { value: themeA.clone() },
      uStateMix: { value: 0 },
      uNightWeight: { value: 0 },
      uTime: { value: 0 },
      uSwitchPulse: { value: 0 },
    };

    const aimGeom = buildAimLaneGeometry();
    const aimMat = new THREE.ShaderMaterial({
      vertexShader: AIM_LANE_VERT,
      fragmentShader: AIM_LANE_FRAG,
      uniforms: this.aimUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.aimLaneMesh = new THREE.Mesh(aimGeom, aimMat);
    this.aimLaneMesh.renderOrder = 1;
    this.aimLaneMesh.frustumCulled = false;
    this.aimLaneMesh.visible = SHOW_TRAJECTORY;
    this.scene.add(this.aimLaneMesh);

    // 3. Distance-faded outer corridor rails & floor lane markers
    this.railUniforms = {
      uGridColor: { value: defaultGridColor.clone() },
      uThemeB: { value: themeB.clone() },
      uGridOpacity: { value: 0.22 },
      uNightWeight: { value: 0 },
      uTrackSimZ: { value: 0 },
    };

    const railGeom = buildCorridorRailsGeometry();
    const railMat = new THREE.ShaderMaterial({
      vertexShader: CORRIDOR_RAIL_VERT,
      fragmentShader: CORRIDOR_RAIL_FRAG,
      uniforms: this.railUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.corridorRails = new THREE.Mesh(railGeom, railMat);
    this.corridorRails.frustumCulled = false;
    this.corridorRails.visible = SHOW_CORRIDOR_RAILS;
    this.scene.add(this.corridorRails);

    // 4. GPU-instanced open holographic depth gates (1 draw call for all gates)
    this.gateUniforms = {
      uPlaneSceneZ: { value: 0 },
      uGridColor: { value: defaultGridColor.clone() },
      uThemeA: { value: themeA.clone() },
      uThemeB: { value: themeB.clone() },
      uGridOpacity: { value: 0.24 },
      uNightWeight: { value: 0 },
    };

    const gateGeom = buildDepthGateGeometry();
    const gateMat = new THREE.ShaderMaterial({
      vertexShader: DEPTH_GATE_VERT,
      fragmentShader: DEPTH_GATE_FRAG,
      uniforms: this.gateUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.depthGates = new THREE.InstancedMesh(gateGeom, gateMat, GATE_COUNT);
    this.depthGates.frustumCulled = false;
    this.depthGates.visible = SHOW_DEPTH_GATES;
    this.scene.add(this.depthGates);

    this.disposableGeoms.push(matrixGeom, aimGeom, railGeom, gateGeom);
    this.disposableMats.push(matrixMat, aimMat, railMat, gateMat);
  }

  /** Called by BiomeEnvironment each frame to keep grid contrast balanced across all 4 biomes. */
  setBiomeStyle(color: THREE.Color, opacity: number, nightWeight: number): void {
    const safeNight = THREE.MathUtils.clamp(nightWeight, 0, 1);
    const boostedOpacity = THREE.MathUtils.clamp(opacity * 1.18, 0.14, 0.36);

    this.matrixUniforms.uGridColor.value.copy(color);
    this.matrixUniforms.uGridOpacity.value = boostedOpacity;
    this.matrixUniforms.uNightWeight.value = safeNight;

    this.aimUniforms.uNightWeight.value = safeNight;

    this.railUniforms.uGridColor.value.copy(color);
    this.railUniforms.uGridOpacity.value = boostedOpacity;
    this.railUniforms.uNightWeight.value = safeNight;

    this.gateUniforms.uGridColor.value.copy(color);
    this.gateUniforms.uGridOpacity.value = boostedOpacity;
    this.gateUniforms.uNightWeight.value = safeNight;
  }

  update(snapshot: SimSnapshot, sceneZ: number, dtSec: number, visible: boolean): void {
    if (this.disposed) {
      return;
    }

    this.matrixPlane.visible = visible && SHOW_MATRIX_PLANE;
    this.corridorRails.visible = visible && SHOW_CORRIDOR_RAILS;
    this.depthGates.visible = visible && SHOW_DEPTH_GATES;
    const showActive = visible && !snapshot.crashed;
    this.aimLaneMesh.visible = showActive && SHOW_TRAJECTORY;

    if (!visible) {
      return;
    }

    const timeSec = snapshot.timeMs * 0.001;

    // Resolve the discrete cell currently occupied by the plane's physical coordinates
    const col = nearestCellIndex(snapshot.x);
    const level = nearestCellIndex(snapshot.y);
    const targetX = cellToWorld(col);
    const targetY = cellToWorld(level);

    if (!this.activeInitialized) {
      this.activeInitialized = true;
      this.activeCol = col;
      this.activeLevel = level;
      this.smoothActiveX = targetX;
      this.smoothActiveY = targetY;
    } else {
      if (col !== this.activeCol || level !== this.activeLevel) {
        this.activeCol = col;
        this.activeLevel = level;
        this.switchPulse = 1.0;
      }
      // Snappy exponential glide so switching cells feels crisp yet silky smooth
      const glide = 1 - Math.exp(-24 * dtSec);
      this.smoothActiveX += (targetX - this.smoothActiveX) * glide;
      this.smoothActiveY += (targetY - this.smoothActiveY) * glide;
    }

    this.switchPulse = Math.max(0, this.switchPulse - dtSec * 3.6);

    // Subtle contextual tint on special states (damage flash, double-score, speed boost, magnet)
    let stateMix = 0;
    if (snapshot.obstaclePenaltyMs > 0) {
      this.matrixUniforms.uStateTint.value.copy(this.colorDanger);
      this.aimUniforms.uStateTint.value.copy(this.colorDanger);
      stateMix = 0.72 * (0.55 + 0.45 * Math.sin(snapshot.timeMs * 0.04));
    } else if (snapshot.doubleScoreActive) {
      this.matrixUniforms.uStateTint.value.copy(this.colorGold);
      this.aimUniforms.uStateTint.value.copy(this.colorGold);
      stateMix = 0.65;
    } else if (snapshot.boostTimerMs > 0 || snapshot.startBoostActive) {
      this.matrixUniforms.uStateTint.value.copy(this.colorBoost);
      this.aimUniforms.uStateTint.value.copy(this.colorBoost);
      stateMix = 0.45;
    } else if (snapshot.magnetActive) {
      this.matrixUniforms.uStateTint.value.copy(this.colorMagnet);
      this.aimUniforms.uStateTint.value.copy(this.colorMagnet);
      stateMix = 0.35;
    }

    // 1. Update plane-local 3x3 matrix plane (when enabled)
    if (this.matrixPlane.visible) {
      this.matrixPlane.position.set(0, 0, sceneZ + MATRIX_PLANE_Z_OFFSET);
      this.matrixUniforms.uActivePos.value.set(this.smoothActiveX, this.smoothActiveY);
      this.matrixUniforms.uPlanePos.value.set(snapshot.x, snapshot.y);
      this.matrixUniforms.uSwitchPulse.value = this.switchPulse;
      this.matrixUniforms.uTime.value = timeSec;
      this.matrixUniforms.uStateMix.value = stateMix;
      this.matrixUniforms.uMagnetPulse.value = snapshot.magnetActive ? 1.0 : 0.0;
      this.matrixUniforms.uShowActive.value = showActive && SHOW_ACTIVE_CELL_BOX ? 1.0 : 0.0;
    }

    // 2. Update active lane forward aim beams & reticle (trajectory)
    if (this.aimLaneMesh.visible) {
      this.aimLaneMesh.position.set(this.smoothActiveX, this.smoothActiveY, sceneZ);
      this.aimUniforms.uStateMix.value = stateMix;
      this.aimUniforms.uTime.value = timeSec;
      this.aimUniforms.uSwitchPulse.value = this.switchPulse;
    }

    // 3. Update outer corridor rails (when enabled)
    if (this.corridorRails.visible) {
      this.corridorRails.position.z = sceneZ;
      this.railUniforms.uTrackSimZ.value = snapshot.z;
    }

    // 4. Update GPU-instanced holographic depth gates (when enabled)
    if (this.depthGates.visible) {
      this.gateUniforms.uPlaneSceneZ.value = sceneZ;
      const firstGateSimZ = Math.floor(snapshot.z / GATE_SPACING) * GATE_SPACING + GATE_SPACING;
      let visibleCount = 0;
      for (let i = 0; i < GATE_COUNT; i++) {
        const gateSimZ = firstGateSimZ + i * GATE_SPACING;
        if (gateSimZ <= this.trackLengthZ - 6) {
          this.gateMatrix.makeTranslation(0, 0, -gateSimZ);
          this.depthGates.setMatrixAt(visibleCount++, this.gateMatrix);
        }
      }
      this.depthGates.count = visibleCount;
      this.depthGates.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.scene.remove(this.matrixPlane, this.aimLaneMesh, this.corridorRails, this.depthGates);
    for (const geom of this.disposableGeoms) {
      geom.dispose();
    }
    for (const mat of this.disposableMats) {
      mat.dispose();
    }
  }
}
