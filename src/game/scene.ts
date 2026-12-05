import * as THREE from 'three';
import { CELL_SIZE } from '../../shared/constants';
import { positionAt } from '../../shared/scoring';
import type {
  Ghost,
  RaceOpponent,
  ObstacleVariant,
  PlaneId,
  Theme,
  ThemeId,
  TrackData,
  TrackObject,
} from '../../shared/types';
import {
  createDoubleTokenModel,
  createIdeTokenPalette,
  getDefaultPlaneId,
  loadModel,
  type DoubleTokenModel,
  type IdeTokenPalette,
} from '../assets/index';
import { THEMES } from '../themes/index';
import { cellToWorld, type SimSnapshot } from './simulation';
import { createGhostPlaneModel, resolveGhostPlaneId } from './planeModels';

const VISIBLE_AHEAD = 220;
const VISIBLE_BEHIND = 10;
const TUNNEL_RING_SPACING = 25;
const TUNNEL_RING_COUNT = 10;

const TRAIL_POINTS = 26;
const PARTICLE_POOL_SIZE = 56;
const SMOKE_POOL_SIZE = 28;
const WINGTIP_HALF_SPAN = 1.02;

// ---- Finish landing animation (purely visual, runs after the result is final) ----
export const LANDING_APPROACH_SEC = 1.5; // glide from the finish gate down onto the runway
export const LANDING_ROLLOUT_SEC = 1.6; // braking on the runway until the plane stops
export const LANDING_HOLD_SEC = 0.7; // parked shot before the result screen
export const LANDING_TOTAL_MS = Math.round(
  (LANDING_APPROACH_SEC + LANDING_ROLLOUT_SEC + LANDING_HOLD_SEC) * 1000,
);
const LANDING_TOUCHDOWN_SPEED = 24;
const RUNWAY_Y = -CELL_SIZE * 1.65 - 1.2; // just under the finish gate's bottom bar
const RUNWAY_START_OFFSET = 12; // sim units past the finish line
const RUNWAY_LENGTH = 220;
const RUNWAY_WIDTH = 9;
const GEAR_CLEARANCE = 0.78; // plane origin height above the runway with wheels down
const AD_BILLBOARD_OFFSET_Z = 125; // past the finish line, beyond the farthest stop point

/** Ad billboard next to the runway: edit these to change the message. */
const AD_TITLE = 'Air';
const AD_TAGLINE = 'Flying on your tokens';
/** On-screen message shown while the plane lands. */
const LANDING_MESSAGE_TOP = 'Cleared for landing.';
const LANDING_MESSAGE_BOTTOM = 'Powered by Air.';
/** The sky message never gets more opaque than this (it should feel like part of the sky). */
const LANDING_MESSAGE_OPACITY = 0.38;

function smoothstep(edge0: number, edge1: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const DEFAULT_THEME: Theme = {
  id: 'pycharm',
  name: 'PyCharm',
  gradient: ['#FE2857', '#FC801D'],
  background: '#191A1C',
  accent: '#FE2857',
};

const VARIANT_ORDER: ObstacleVariant[] = [
  'merge-conflict',
  'syntax-error',
  'indexing',
  'segfault',
];

const VARIANT_CONFIG: Record<
  ObstacleVariant,
  { label: string; icon: string; color: number; emissive: number; cssBg: string; cssBorder: string }
> = {
  'merge-conflict': {
    label: 'MERGE CONFLICT',
    icon: '<<< >>>',
    color: 0xf97316,
    emissive: 0x7c2d12,
    cssBg: '#431407',
    cssBorder: '#fb923c',
  },
  'syntax-error': {
    label: 'SYNTAX ERROR',
    icon: '</>',
    color: 0xef4444,
    emissive: 0x7f1d1d,
    cssBg: '#450a0a',
    cssBorder: '#f87171',
  },
  indexing: {
    label: 'INDEXING...',
    icon: '⟳ 99%',
    color: 0xeab308,
    emissive: 0x713f12,
    cssBg: '#422006',
    cssBorder: '#fde047',
  },
  segfault: {
    label: 'SEGFAULT',
    icon: '0x0000',
    color: 0xa855f7,
    emissive: 0x581c87,
    cssBg: '#2e1065',
    cssBorder: '#c084fc',
  },
};

function resolveTheme(themeId: ThemeId): Theme {
  return THEMES[themeId] ?? DEFAULT_THEME;
}

/**
 * Maps simulation coordinates (x: left=-3..right=+3, y: bottom=-3..top=+3, z: forward 0..length_z)
 * into Three.js right-handed space where camera looks toward -Z, so -X is screen-left and +X is screen-right.
 */
function simToSceneZ(simZ: number): number {
  return -simZ;
}

function createGradientTexture(theme: Theme): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    const c0 = theme.gradient[0] ?? theme.accent;
    const c1 = theme.gradient[theme.gradient.length - 1] ?? theme.accent;
    grad.addColorStop(0.0, theme.background);
    grad.addColorStop(0.42, theme.background);
    grad.addColorStop(0.76, c0);
    grad.addColorStop(1.0, c1);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createGhostLabelTexture(
  nickname: string,
  agent: string,
  tag = 'GHOST',
  accent = '#7dd3fc',
  border = 'rgba(125, 211, 252, 0.75)',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const padX = 16;
    const padY = 12;
    const w = canvas.width - padX * 2;
    const h = canvas.height - padY * 2;
    const r = 20;
    ctx.fillStyle = 'rgba(10, 18, 34, 0.72)';
    ctx.strokeStyle = border;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(padX + r, padY);
    ctx.lineTo(padX + w - r, padY);
    ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
    ctx.lineTo(padX + w, padY + h - r);
    ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
    ctx.lineTo(padX + r, padY + h);
    ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
    ctx.lineTo(padX, padY + r);
    ctx.quadraticCurveTo(padX, padY, padX + r, padY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e0f2fe';
    ctx.font = '700 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(nickname.slice(0, 16), canvas.width / 2, canvas.height / 2 - 11);

    ctx.fillStyle = accent;
    ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${tag} · ${agent}`, canvas.width / 2, canvas.height / 2 + 19);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createRoadblockLabelTexture(variant: ObstacleVariant): THREE.CanvasTexture {
  const cfg = VARIANT_CONFIG[variant];
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = cfg.cssBg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Warning stripes along top & bottom edges
    ctx.fillStyle = cfg.cssBorder;
    ctx.fillRect(0, 0, canvas.width, 14);
    ctx.fillRect(0, canvas.height - 14, canvas.width, 14);

    ctx.strokeStyle = cfg.cssBorder;
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = cfg.cssBorder;
    ctx.font = '800 34px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(cfg.icon, canvas.width / 2, 58);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 24px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(cfg.label, canvas.width / 2, 112);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

interface PooledParticle {
  mesh: THREE.Mesh;
  active: boolean;
  lifeSec: number;
  maxLifeSec: number;
  vx: number;
  vy: number;
  vz: number;
  growRate: number;
}

interface WingTrail {
  line: THREE.Line;
  positions: Float32Array;
  geom: THREE.BufferGeometry;
  mat: THREE.LineBasicMaterial;
  initialized: boolean;
}

interface RoadblockRenderItem {
  z: number;
  cx: number;
  cy: number;
  spanCols: number;
  spanLevels: number;
  variant: ObstacleVariant;
}

interface RoadblockPoolEntry {
  group: THREE.Group;
  blockMesh: THREE.Mesh;
  labelMesh: THREE.Mesh;
}

function groupRoadblocks(objects: TrackObject[]): {
  roadblocks: RoadblockRenderItem[];
  pickups: TrackObject[];
} {
  const pickups: TrackObject[] = [];
  const grouped = new Map<string, TrackObject[]>();
  const singles: TrackObject[] = [];

  for (const obj of objects) {
    if (obj.type !== 'obstacle') {
      pickups.push(obj);
      continue;
    }
    if (obj.groupId) {
      const list = grouped.get(obj.groupId);
      if (list) {
        list.push(obj);
      } else {
        grouped.set(obj.groupId, [obj]);
      }
    } else {
      singles.push(obj);
    }
  }

  const roadblocks: RoadblockRenderItem[] = [];
  let variantIdx = 0;

  for (const cells of grouped.values()) {
    let minCol = 2;
    let maxCol = 0;
    let minLevel = 2;
    let maxLevel = 0;
    let z = cells[0].z;
    let variant: ObstacleVariant | undefined;

    for (const c of cells) {
      if (c.col < minCol) minCol = c.col;
      if (c.col > maxCol) maxCol = c.col;
      if (c.level < minLevel) minLevel = c.level;
      if (c.level > maxLevel) maxLevel = c.level;
      if (c.variant) variant = c.variant;
    }

    const spanCols = maxCol - minCol + 1;
    const spanLevels = maxLevel - minLevel + 1;
    const cx = ((minCol + maxCol) / 2 - 1) * CELL_SIZE;
    const cy = ((minLevel + maxLevel) / 2 - 1) * CELL_SIZE;
    roadblocks.push({
      z,
      cx,
      cy,
      spanCols,
      spanLevels,
      variant: variant ?? VARIANT_ORDER[variantIdx++ % VARIANT_ORDER.length],
    });
  }

  for (const obj of singles) {
    roadblocks.push({
      z: obj.z,
      cx: cellToWorld(obj.col),
      cy: cellToWorld(obj.level),
      spanCols: 1,
      spanLevels: 1,
      variant: obj.variant ?? VARIANT_ORDER[variantIdx++ % VARIANT_ORDER.length],
    });
  }

  roadblocks.sort((a, b) => a.z - b.z);
  pickups.sort((a, b) => a.z - b.z);
  return { roadblocks, pickups };
}

interface PlaneStyle {
  color: number;
  emissive: number;
  emissiveIntensity: number;
  opacity: number;
  tag: string;
  labelAccent: string;
  labelBorder: string;
}

const GHOST_STYLE: PlaneStyle = {
  color: 0x7dd3fc,
  emissive: 0x38bdf8,
  emissiveIntensity: 0.45,
  opacity: 0.4,
  tag: 'GHOST',
  labelAccent: '#7dd3fc',
  labelBorder: 'rgba(125, 211, 252, 0.75)',
};

const OPPONENT_STYLE: PlaneStyle = {
  color: 0x4ade80,
  emissive: 0x16a34a,
  emissiveIntensity: 0.35,
  opacity: 1,
  tag: 'AGENT',
  labelAccent: '#86efac',
  labelBorder: 'rgba(74, 222, 128, 0.85)',
};

export class RaceScene {
  private readonly container: HTMLElement;
  private readonly track: TrackData;
  private readonly ghost: Ghost | null;
  private readonly planeId: PlaneId;
  private readonly opponentPlaneId: PlaneId | null;
  private readonly theme: Theme;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly bgTexture: THREE.CanvasTexture;

  private readonly planeRoot: THREE.Group;
  private readonly planeVisual: THREE.Group;
  private readonly planeModelSlot: THREE.Group;
  private readonly thrusterMesh: THREE.Mesh;
  private readonly thrusterMat: THREE.MeshBasicMaterial;
  private readonly shieldBubble: THREE.Mesh;
  private readonly magnetRing: THREE.Mesh;
  private readonly doubleScoreRing: THREE.Mesh;
  private readonly fastTravelRing: THREE.Mesh;
  private readonly cellHighlight: THREE.LineSegments;

  // Dual wingtip contrails (zero per-frame allocations)
  private readonly leftTrail: WingTrail;
  private readonly rightTrail: WingTrail;
  private readonly themeTrailHex: number;

  // Pooled VFX sparks, engine smoke puffs & shockwave ring
  private readonly particles: PooledParticle[] = [];
  private readonly smokePuffs: PooledParticle[] = [];
  private readonly particleCoinMat: THREE.MeshBasicMaterial;
  private readonly particleObstacleMat: THREE.MeshBasicMaterial;
  private readonly particleBoostMat: THREE.MeshBasicMaterial;
  private readonly particleRepairMat: THREE.MeshBasicMaterial;
  private readonly particleDoubleMat: THREE.MeshBasicMaterial;
  private readonly particleExplosionMat: THREE.MeshBasicMaterial;
  private readonly smokeMat: THREE.MeshBasicMaterial;
  private smokeEmitAccumSec = 0;

  private readonly shockwaveMesh: THREE.Mesh;
  private readonly shockwaveMat: THREE.MeshBasicMaterial;
  private shockwaveLifeSec = 0;
  private shockwaveMaxLifeSec = 0.35;
  private shockwaveMaxScale = 3.6;

  // Visual juice state (never affects simulation)
  private cameraShakeSec = 0;
  private cameraShakeMaxSec = 0.28;
  private cameraShakeAmp = 0.38;
  private coinPulseSec = 0;
  private baseFovDeg = 68;
  private currentFovBoostDeg = 0;
  private lastWallMs = 0;
  private planeExploded = false;

  // Optional ghost airplane & floating nickname label
  private readonly ghostRoot: THREE.Group | null = null;
  private readonly ghostVisual: THREE.Group | null = null;
  private readonly ghostModelSlot: THREE.Group | null = null;
  private readonly ghostMat: THREE.MeshStandardMaterial | null = null;

  // Optional "vs agent" opponent plane, driven by its own simulation snapshot
  private readonly opponentRoot: THREE.Group | null = null;
  private readonly opponentVisual: THREE.Group | null = null;
  private readonly opponentModelSlot: THREE.Group | null = null;
  private readonly opponentMat: THREE.MeshStandardMaterial | null = null;
  private opponentSnap: SimSnapshot | null = null;

  private readonly tunnelRings: THREE.LineSegments[] = [];
  private readonly railGroup: THREE.Group;

  // Pre-grouped roadblocks & sorted pickups
  private readonly roadblocks: RoadblockRenderItem[];
  private readonly pickups: TrackObject[];
  private roadblockWindowIdx = 0;
  private pickupWindowIdx = 0;

  // Shared geometries & materials for pooled track objects
  private readonly tokenPalette: IdeTokenPalette;
  private readonly doubleTokenModel: DoubleTokenModel;
  private readonly boostGeom: THREE.TorusGeometry;
  private readonly boostMat: THREE.MeshStandardMaterial;
  private readonly magnetPickupGeom: THREE.TorusKnotGeometry;
  private readonly magnetPickupMat: THREE.MeshStandardMaterial;
  private readonly doublePickupGeom: THREE.OctahedronGeometry;
  private readonly doublePickupMat: THREE.MeshStandardMaterial;
  private readonly repairBarHGeom: THREE.BoxGeometry;
  private readonly repairBarVGeom: THREE.BoxGeometry;
  private readonly repairPickupMat: THREE.MeshStandardMaterial;

  // Roadblock unit geometries & 4 dev-variant materials/labels
  private readonly unitBoxGeom: THREE.BoxGeometry;
  private readonly unitLabelGeom: THREE.PlaneGeometry;
  private readonly variantBlockMats: Record<ObstacleVariant, THREE.MeshStandardMaterial>;
  private readonly variantLabelMats: Record<ObstacleVariant, THREE.MeshBasicMaterial>;

  // Loaded .glb / 3D templates from src/assets/index.ts loadModel()
  private boostTemplate: THREE.Object3D | null = null;
  private magnetTemplate: THREE.Object3D | null = null;
  private doubleTemplate: THREE.Object3D | null = null;
  private repairTemplate: THREE.Object3D | null = null;

  private readonly coinPool: THREE.Object3D[] = [];
  private readonly boostPool: THREE.Object3D[] = [];
  private readonly magnetPool: THREE.Object3D[] = [];
  private readonly doublePool: THREE.Object3D[] = [];
  private readonly repairPool: THREE.Object3D[] = [];
  private readonly roadblockPool: RoadblockPoolEntry[] = [];
  private readonly collectedIds = new Set<string>();

  private readonly resizeObserver: ResizeObserver;
  private readonly disposableGeoms: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];
  private readonly disposableTextures: THREE.Texture[] = [];

  private disposed = false;

  // Landing animation state
  private readonly landingGear: THREE.Group;
  private readonly particleDustMat: THREE.MeshBasicMaterial;
  private landingSnap: SimSnapshot | null = null;
  private landingCamBlend = 0;
  private touchedDown = false;
  private landingMessage: HTMLDivElement | null = null;

  constructor(
    container: HTMLElement,
    track: TrackData,
    themeId: ThemeId,
    ghost: Ghost | null,
    planeId: PlaneId,
    opponent: RaceOpponent | null = null,
  ) {
    this.container = container;
    this.track = track;
    this.ghost = ghost;
    this.planeId = planeId;
    this.opponentPlaneId = opponent ? getDefaultPlaneId(opponent.agent) : null;
    this.theme = resolveTheme(themeId);
    this.themeTrailHex = new THREE.Color(this.theme.gradient[1] ?? this.theme.accent).getHex();

    const grouped = groupRoadblocks(track.objects);
    this.roadblocks = grouped.roadblocks;
    this.pickups = grouped.pickups;

    this.scene = new THREE.Scene();
    this.bgTexture = createGradientTexture(this.theme);
    this.disposableTextures.push(this.bgTexture);
    this.scene.background = this.bgTexture;
    this.scene.fog = new THREE.Fog(new THREE.Color(this.theme.background), 110, VISIBLE_AHEAD + 30);

    this.camera = new THREE.PerspectiveCamera(68, 9 / 16, 0.5, VISIBLE_AHEAD + 80);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';

    this.container.style.touchAction = 'none';
    this.container.appendChild(this.renderer.domElement);

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.2);
    this.scene.add(hemiLight);
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.95);
    dirLight.position.set(10, 18, 12);
    this.scene.add(dirLight);

    // 3x3 corridor grid & moving depth rings
    this.railGroup = this.buildGuideRails();
    this.scene.add(this.railGroup);
    this.buildTunnelRings();
    this.buildFinishGate();
    this.buildRunway();
    this.buildAdBillboard();

    this.cellHighlight = this.buildCellHighlight();
    this.scene.add(this.cellHighlight);

    // Player plane + auras
    const plane = this.buildPrimitivePlane();
    this.planeRoot = plane.root;
    this.planeVisual = plane.visual;
    this.planeModelSlot = plane.modelSlot;
    this.thrusterMesh = plane.thruster;
    this.thrusterMat = plane.thrusterMat;
    this.shieldBubble = plane.shieldBubble;
    this.magnetRing = plane.magnetRing;
    this.doubleScoreRing = plane.doubleScoreRing;
    this.fastTravelRing = plane.fastTravelRing;
    this.landingGear = this.buildLandingGear();
    this.planeVisual.add(this.landingGear);
    this.scene.add(this.planeRoot);

    // Dual wingtip contrails
    this.leftTrail = this.buildWingTrail();
    this.rightTrail = this.buildWingTrail();
    this.scene.add(this.leftTrail.line, this.rightTrail.line);

    // Pooled VFX sparks
    const particleGeom = new THREE.OctahedronGeometry(0.2, 0);
    this.particleCoinMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    this.particleObstacleMat = new THREE.MeshBasicMaterial({ color: 0xff4d6d });
    this.particleBoostMat = new THREE.MeshBasicMaterial({ color: 0x22e5ff });
    this.particleRepairMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    this.particleDoubleMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    this.particleExplosionMat = new THREE.MeshBasicMaterial({ color: 0xff6b00 });
    this.particleDustMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1 });
    this.disposableGeoms.push(particleGeom);
    this.disposableMats.push(
      this.particleCoinMat,
      this.particleObstacleMat,
      this.particleBoostMat,
      this.particleRepairMat,
      this.particleDoubleMat,
      this.particleExplosionMat,
      this.particleDustMat,
    );

    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(particleGeom, this.particleCoinMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        active: false,
        lifeSec: 0,
        maxLifeSec: 0.35,
        vx: 0,
        vy: 0,
        vz: 0,
        growRate: 0,
      });
    }

    // Pooled engine smoke puffs (for 1 HP damaged state & crash explosion)
    const smokeGeom = new THREE.DodecahedronGeometry(0.32, 0);
    this.smokeMat = new THREE.MeshBasicMaterial({
      color: 0x334155,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    this.disposableGeoms.push(smokeGeom);
    this.disposableMats.push(this.smokeMat);

    for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(smokeGeom, this.smokeMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.smokePuffs.push({
        mesh,
        active: false,
        lifeSec: 0,
        maxLifeSec: 0.65,
        vx: 0,
        vy: 0,
        vz: 0,
        growRate: 1.8,
      });
    }

    // Shockwave ring
    const shockGeom = new THREE.TorusGeometry(1.1, 0.09, 6, 24);
    this.shockwaveMat = new THREE.MeshBasicMaterial({
      color: 0x22e5ff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.shockwaveMesh = new THREE.Mesh(shockGeom, this.shockwaveMat);
    this.shockwaveMesh.visible = false;
    this.scene.add(this.shockwaveMesh);
    this.disposableGeoms.push(shockGeom);
    this.disposableMats.push(this.shockwaveMat);

    // Optional ghost airplane
    if (this.ghost && this.ghost.path.length >= 4) {
      const ghostRig = this.buildGhostPlane(this.ghost);
      this.ghostRoot = ghostRig.root;
      this.ghostVisual = ghostRig.visual;
      this.ghostModelSlot = ghostRig.modelSlot;
      this.ghostMat = ghostRig.ghostMat;
      this.scene.add(this.ghostRoot);
    }

    // Optional vs-agent opponent airplane (solid, green, labelled AGENT)
    if (opponent) {
      const oppRig = this.buildGhostPlane(opponent, OPPONENT_STYLE);
      this.opponentRoot = oppRig.root;
      this.opponentVisual = oppRig.visual;
      this.opponentModelSlot = oppRig.modelSlot;
      this.opponentMat = oppRig.ghostMat;
      this.opponentRoot.visible = false;
      this.scene.add(this.opponentRoot);
    }

    // Shared pickup geometries & materials
    // Shared 3D JetBrains IDE tokens (1 shared geometry + 13 prebuilt materials)
    this.tokenPalette = createIdeTokenPalette(256);
    this.doubleTokenModel = createDoubleTokenModel({ textureSize: 256 });
    this.doubleTemplate = this.doubleTokenModel.group;

    this.boostGeom = new THREE.TorusGeometry(0.95, 0.2, 8, 18);
    this.boostMat = new THREE.MeshStandardMaterial({
      color: 0x22e5ff,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.6,
      roughness: 0.2,
      metalness: 0.5,
    });

    this.magnetPickupGeom = new THREE.TorusKnotGeometry(0.5, 0.15, 24, 6);
    this.magnetPickupMat = new THREE.MeshStandardMaterial({
      color: 0xe879f9,
      emissive: 0xa21caf,
      emissiveIntensity: 0.55,
      roughness: 0.2,
      metalness: 0.6,
    });

    this.doublePickupGeom = new THREE.OctahedronGeometry(0.78, 0);
    this.doublePickupMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xd97706,
      emissiveIntensity: 0.65,
      roughness: 0.18,
      metalness: 0.75,
    });

    this.repairBarHGeom = new THREE.BoxGeometry(1.35, 0.42, 0.42);
    this.repairBarVGeom = new THREE.BoxGeometry(0.42, 1.35, 0.42);
    this.repairPickupMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x15803d,
      emissiveIntensity: 0.6,
      roughness: 0.25,
      metalness: 0.35,
    });

    this.disposableGeoms.push(
      this.boostGeom,
      this.magnetPickupGeom,
      this.doublePickupGeom,
      this.repairBarHGeom,
      this.repairBarVGeom,
    );
    this.disposableMats.push(
      this.boostMat,
      this.magnetPickupMat,
      this.doublePickupMat,
      this.repairPickupMat,
    );

    // Roadblock unit geometry + 4 cached dev-variant materials & label badges
    this.unitBoxGeom = new THREE.BoxGeometry(1, 1, 1);
    this.unitLabelGeom = new THREE.PlaneGeometry(1, 1);
    this.disposableGeoms.push(this.unitBoxGeom, this.unitLabelGeom);

    this.variantBlockMats = {} as Record<ObstacleVariant, THREE.MeshStandardMaterial>;
    this.variantLabelMats = {} as Record<ObstacleVariant, THREE.MeshBasicMaterial>;
    for (const variant of VARIANT_ORDER) {
      const cfg = VARIANT_CONFIG[variant];
      const blockMat = new THREE.MeshStandardMaterial({
        color: cfg.color,
        emissive: cfg.emissive,
        emissiveIntensity: 0.45,
        roughness: 0.38,
        metalness: 0.22,
      });
      const labelTex = createRoadblockLabelTexture(variant);
      const labelMat = new THREE.MeshBasicMaterial({ map: labelTex });
      this.variantBlockMats[variant] = blockMat;
      this.variantLabelMats[variant] = labelMat;
      this.disposableMats.push(blockMat, labelMat);
      this.disposableTextures.push(labelTex);
    }

    // Pre-allocate object pools
    this.preallocatePool(
      this.coinPool,
      this.tokenPalette.geometry,
      this.tokenPalette.sets[0].materials,
      40,
    );
    this.preallocatePool(this.boostPool, this.boostGeom, this.boostMat, 10);
    this.preallocatePool(this.magnetPool, this.magnetPickupGeom, this.magnetPickupMat, 6);
    this.preallocateTemplatePool(this.doublePool, this.doubleTemplate, 6);
    this.preallocateRepairPool(6);
    this.preallocateRoadblockPool(32);

    this.loadExternalModels();

    this.handleResize();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
  }

  markObjectsCollected(ids: string[]): void {
    for (const id of ids) {
      this.collectedIds.add(id);
    }
  }

  markCoinsCollected(ids: string[]): void {
    this.markObjectsCollected(ids);
  }

  triggerCoinEffect(x: number, y: number, simZ: number): void {
    this.coinPulseSec = 0.16;
    this.spawnBurst(x, y, simToSceneZ(simZ), this.particleCoinMat, 7, 7.5, 0.34);
  }

  triggerObstacleEffect(x: number, y: number, simZ: number): void {
    this.cameraShakeSec = 0.32;
    this.cameraShakeMaxSec = 0.32;
    this.cameraShakeAmp = 0.45;
    this.spawnBurst(x, y, simToSceneZ(simZ), this.particleObstacleMat, 12, 9.5, 0.45);
    this.spawnSmokePuff(x, y, simToSceneZ(simZ), 3.5);
  }

  triggerShieldEffect(x: number, y: number, simZ: number): void {
    this.cameraShakeSec = 0.22;
    this.cameraShakeMaxSec = 0.22;
    this.cameraShakeAmp = 0.28;
    this.triggerShockwave(x, y, simToSceneZ(simZ), 0x38bdf8, 0.34, 3.6);
    this.spawnBurst(x, y, simToSceneZ(simZ), this.particleBoostMat, 10, 8.5, 0.36);
  }

  triggerBoostEffect(x: number, y: number, simZ: number): void {
    this.triggerShockwave(x, y, simToSceneZ(simZ), 0x22e5ff, 0.38, 3.8);
    this.spawnBurst(x, y, simToSceneZ(simZ), this.particleBoostMat, 9, 10.5, 0.36);
  }

  triggerMagnetEffect(x: number, y: number, simZ: number): void {
    this.triggerShockwave(x, y, simToSceneZ(simZ), 0xe879f9, 0.4, 4.0);
    this.spawnBurst(x, y, simToSceneZ(simZ), this.particleCoinMat, 10, 8.0, 0.38);
  }

  triggerDoubleScoreEffect(x: number, y: number, simZ: number): void {
    this.triggerShockwave(x, y, simToSceneZ(simZ), 0xfacc15, 0.42, 4.2);
    this.spawnBurst(x, y, simToSceneZ(simZ), this.particleDoubleMat, 12, 9.0, 0.4);
  }

  triggerRepairEffect(x: number, y: number, simZ: number): void {
    this.triggerShockwave(x, y, simToSceneZ(simZ), 0x22c55e, 0.42, 4.0);
    this.spawnBurst(x, y, simToSceneZ(simZ), this.particleRepairMat, 12, 8.0, 0.42);
  }

  /** Vs-agent mode: the opponent's (interpolated) state for the next render. */
  setOpponentSnapshot(snapshot: SimSnapshot | null): void {
    this.opponentSnap = snapshot;
  }

  /** Vs-agent mode: the opponent exploded. No camera shake, the player's plane is untouched. */
  triggerOpponentCrashEffect(x: number, y: number, simZ: number): void {
    const z = simToSceneZ(simZ);
    this.triggerShockwave(x, y, z, 0xff5500, 0.55, 5.0);
    this.spawnBurst(x, y, z, this.particleExplosionMat, 18, 12, 0.65);
  }

  /** Vs-agent mode: a lane change was refused because the other plane holds that cell. */
  triggerBlockedEffect(x: number, y: number, simZ: number): void {
    this.cameraShakeSec = 0.18;
    this.cameraShakeMaxSec = 0.18;
    this.cameraShakeAmp = 0.22;
    this.spawnBurst(x, y, simToSceneZ(simZ), this.particleObstacleMat, 6, 6, 0.25);
  }

  triggerCrashEffect(x: number, y: number, simZ: number): void {
    const z = simToSceneZ(simZ);
    this.planeExploded = true;
    this.planeVisual.visible = false;
    this.leftTrail.line.visible = false;
    this.rightTrail.line.visible = false;
    this.shieldBubble.visible = false;
    this.magnetRing.visible = false;
    this.doubleScoreRing.visible = false;
    this.fastTravelRing.visible = false;

    this.cameraShakeSec = 0.7;
    this.cameraShakeMaxSec = 0.7;
    this.cameraShakeAmp = 0.85;
    this.triggerShockwave(x, y, z, 0xff5500, 0.65, 6.2);
    this.spawnBurst(x, y, z, this.particleExplosionMat, 22, 13.5, 0.72);
    this.spawnBurst(x, y, z, this.particleObstacleMat, 14, 10.5, 0.62);
    for (let i = 0; i < 8; i++) {
      this.spawnSmokePuff(
        x + ((i % 3) - 1) * 0.5,
        y + (Math.floor(i / 3) - 1) * 0.4,
        z,
        5.5,
      );
    }
  }

  render(snapshot: SimSnapshot): void {
    if (this.disposed) {
      return;
    }

    const nowWallMs = typeof performance !== 'undefined' ? performance.now() : snapshot.timeMs;
    const dtSec =
      this.lastWallMs > 0 ? Math.min(0.05, Math.max(0.001, (nowWallMs - this.lastWallMs) / 1000)) : 1 / 60;
    this.lastWallMs = nowWallMs;

    const sceneZ = simToSceneZ(snapshot.z);

    // Update player plane transform (hidden after fatal crash explosion)
    this.planeRoot.position.set(snapshot.x, snapshot.y, sceneZ);

    const hasSpeedBoost = snapshot.boostTimerMs > 0 || snapshot.startBoostActive;
    if (!this.planeExploded && !snapshot.crashed) {
      const subtleYaw = snapshot.rollRad * 0.18;
      this.planeVisual.rotation.set(snapshot.pitchRad, Math.PI + subtleYaw, snapshot.rollRad);

      if (this.coinPulseSec > 0) {
        this.coinPulseSec = Math.max(0, this.coinPulseSec - dtSec);
        const pulse = 1 + Math.sin((this.coinPulseSec / 0.16) * Math.PI) * 0.14;
        this.planeVisual.scale.setScalar(pulse);
      } else {
        this.planeVisual.scale.setScalar(1);
      }

      if (snapshot.obstaclePenaltyMs > 0) {
        const blinkOn = Math.floor(snapshot.obstaclePenaltyMs / 75) % 2 === 0;
        this.planeVisual.visible = blinkOn;
      } else {
        this.planeVisual.visible = true;
      }

      const flameScale = 0.7 + snapshot.throttle * 0.9 + (hasSpeedBoost ? 0.65 : 0);
      this.thrusterMesh.scale.set(1, flameScale, 1);
      this.thrusterMat.color.setHex(hasSpeedBoost ? 0x22e5ff : 0xff9f1c);

      this.updateWingTrails(snapshot, sceneZ, hasSpeedBoost);

      // Continuous dark engine smoke while at 1 HP
      if (snapshot.smoking) {
        this.smokeEmitAccumSec += dtSec;
        if (this.smokeEmitAccumSec >= 0.045) {
          this.smokeEmitAccumSec = 0;
          this.spawnSmokePuff(snapshot.x, snapshot.y + 0.08, sceneZ + 1.1, 2.2);
        }
      }

      // Agent & powerup visual indicators
      this.shieldBubble.visible = snapshot.shieldCharges > 0;
      this.magnetRing.visible = snapshot.magnetActive;
      if (snapshot.magnetActive) {
        const pulse = 1 + Math.sin(snapshot.timeMs * 0.012) * 0.14;
        this.magnetRing.scale.set(pulse, pulse, 1);
        this.magnetRing.rotation.z = snapshot.timeMs * 0.004;
      }
      this.doubleScoreRing.visible = snapshot.doubleScoreActive;
      if (snapshot.doubleScoreActive) {
        const pulse = 1.05 + Math.sin(snapshot.timeMs * 0.016) * 0.16;
        this.doubleScoreRing.scale.set(pulse, pulse, 1);
        this.doubleScoreRing.rotation.z = -snapshot.timeMs * 0.007;
      }
      this.fastTravelRing.visible = snapshot.fastTravelActive;
      if (snapshot.fastTravelActive) {
        this.fastTravelRing.rotation.z = -snapshot.timeMs * 0.006;
      }
    } else {
      this.planeVisual.visible = false;
      this.leftTrail.line.visible = false;
      this.rightTrail.line.visible = false;
    }

    // Advance pooled VFX sparks, smoke & shockwave ring (even during post-crash animation)
    this.updateEffects(dtSec);

    // Update ghost airplane
    if (this.ghost && this.ghostRoot && this.ghostVisual) {
      const ghostT = snapshot.phase === 'countdown' ? 0 : snapshot.timeMs;
      const gPos = positionAt(this.ghost.path, ghostT);
      this.ghostRoot.position.set(gPos.x, gPos.y, simToSceneZ(gPos.z));
      this.ghostRoot.visible = !(this.landingSnap && gPos.z >= this.track.length_z - 0.5);

      if (snapshot.phase === 'racing') {
        const gPrev = positionAt(this.ghost.path, Math.max(0, ghostT - 70));
        const gNext = positionAt(this.ghost.path, ghostT + 70);
        const vx = (gNext.x - gPrev.x) / 0.14;
        const vy = (gNext.y - gPrev.y) / 0.14;
        const gRoll = THREE.MathUtils.clamp(-vx * 0.04, -0.65, 0.65);
        const gPitch = THREE.MathUtils.clamp(vy * 0.02, -0.3, 0.3);
        this.ghostVisual.rotation.set(gPitch, Math.PI, gRoll);
      } else {
        this.ghostVisual.rotation.set(0, Math.PI, 0);
      }
    }

    // Update vs-agent opponent (hidden once it crashes and during the player's landing)
    if (this.opponentRoot && this.opponentVisual) {
      const opp = this.opponentSnap;
      const show = opp !== null && !opp.crashed && this.landingSnap === null;
      this.opponentRoot.visible = show;
      if (opp && show) {
        this.opponentRoot.position.set(opp.x, opp.y, simToSceneZ(opp.z));
        this.opponentVisual.rotation.set(opp.pitchRad, Math.PI + opp.rollRad * 0.18, opp.rollRad);
      }
    }

    // The 3x3 grid guides belong to the race, not to the runway
    const landing = this.landingSnap !== null;
    this.cellHighlight.visible = !landing;
    this.railGroup.visible = !landing;

    // Corridor highlight & rings
    this.cellHighlight.position.set(cellToWorld(snapshot.col), cellToWorld(snapshot.level), sceneZ);
    this.railGroup.position.z = sceneZ;

    const firstRingSimZ = Math.floor(snapshot.z / TUNNEL_RING_SPACING) * TUNNEL_RING_SPACING;
    for (let i = 0; i < this.tunnelRings.length; i++) {
      const ringSimZ = firstRingSimZ + i * TUNNEL_RING_SPACING;
      const ring = this.tunnelRings[i];
      if (ringSimZ <= this.track.length_z + TUNNEL_RING_SPACING) {
        ring.visible = true;
        ring.position.z = simToSceneZ(ringSimZ);
      } else {
        ring.visible = false;
      }
    }

    this.updateVisibleObjects(
      snapshot.z,
      snapshot.timeMs,
      snapshot.x,
      snapshot.y,
      snapshot.magnetPullRadius,
    );

    // Smooth FOV kick on speed boost
    const targetFovBoost = hasSpeedBoost ? 5.0 : snapshot.throttle * 1.5;
    const nextFovBoost =
      this.currentFovBoostDeg + (targetFovBoost - this.currentFovBoostDeg) * Math.min(1, 8 * dtSec);
    if (Math.abs(nextFovBoost - this.currentFovBoostDeg) > 0.02) {
      this.currentFovBoostDeg = nextFovBoost;
      this.camera.fov = this.baseFovDeg + this.currentFovBoostDeg;
      this.camera.updateProjectionMatrix();
    }

    // Oblique behind-and-above camera + damped impact / crash shake
    let shakeX = 0;
    let shakeY = 0;
    if (this.cameraShakeSec > 0) {
      this.cameraShakeSec = Math.max(0, this.cameraShakeSec - dtSec);
      const amp = (this.cameraShakeSec / this.cameraShakeMaxSec) * this.cameraShakeAmp;
      shakeX = Math.sin(nowWallMs * 0.095) * amp;
      shakeY = Math.cos(nowWallMs * 0.115) * amp;
    }

    let camX = snapshot.x * 0.42 + shakeX;
    let camY = snapshot.y * 0.42 + 4.1 + shakeY;
    let camZ = sceneZ + 13.5;
    let lookX = snapshot.x * 0.28;
    let lookY = snapshot.y * 0.28 - 0.2;
    let lookZ = sceneZ - 28;

    // Landing: swing from the chase camera to a low behind-right shot of the parked plane
    const k = landing ? this.landingCamBlend : 0;
    if (k > 0) {
      camX += (snapshot.x + 3.4 + shakeX - camX) * k;
      camY += (snapshot.y + 1.7 + shakeY - camY) * k;
      camZ += (sceneZ + 6.8 - camZ) * k;
      lookX += (snapshot.x - 4.2 - lookX) * k; // keeps the plane centred in a narrow portrait view
      lookY += (snapshot.y + 0.4 - lookY) * k;
      lookZ += (sceneZ - 9 - lookZ) * k;
    }

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(lookX, lookY, lookZ);

    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Visual-only landing after the finish line: the plane glides from where it crossed the gate down
   * onto the runway, lowers its gear, touches down with a dust puff and brakes to a stop.
   * `finish` is the simulation's final snapshot; `tSec` is time since the finish.
   */
  renderLanding(finish: SimSnapshot, tSec: number): void {
    if (this.disposed) {
      return;
    }
    const TA = LANDING_APPROACH_SEC;
    const TB = LANDING_ROLLOUT_SEC;
    const v0 = Math.max(finish.speed, LANDING_TOUCHDOWN_SPEED);
    const vt = LANDING_TOUCHDOWN_SPEED;
    const groundY = RUNWAY_Y + GEAR_CLEARANCE;
    const t = Math.max(0, tSec);

    let dz: number;
    let x: number;
    let y: number;
    let pitch: number;
    let speed: number;
    if (t < TA) {
      const u = t / TA;
      dz = v0 * t + ((vt - v0) * t * t) / (2 * TA);
      speed = v0 + (vt - v0) * u;
      const lateral = smoothstep(0, 1, u);
      const descent = 1 - (1 - u) * (1 - u); // vertical speed reaches zero at touchdown (flare)
      x = finish.x * (1 - lateral);
      y = finish.y + (groundY - finish.y) * descent;
      // Nose down while descending, flare nose-up just before the wheels touch
      const dive = finish.y > groundY ? -0.2 * Math.sin(Math.PI * Math.min(1, u * 1.3)) : 0;
      pitch = finish.pitchRad * (1 - u) + dive + 0.17 * smoothstep(0.62, 1, u);
    } else {
      const s = Math.min(t - TA, TB);
      dz = v0 * TA + ((vt - v0) * TA) / 2 + vt * s - (vt * s * s) / (2 * TB);
      speed = vt * (1 - s / TB);
      x = 0;
      y = groundY;
      pitch = 0.17 * (1 - smoothstep(0, 0.45, s));
      // Small suspension bounce on touchdown
      y += Math.sin(Math.min(1, s / 0.35) * Math.PI) * 0.12 * (1 - Math.min(1, s / 0.35));
    }

    if (!this.touchedDown && t >= TA) {
      this.touchedDown = true;
      const sceneZ = simToSceneZ(finish.z + dz);
      this.spawnBurst(-0.35, RUNWAY_Y + 0.15, sceneZ, this.particleDustMat, 7, 3.2, 0.55);
      this.spawnBurst(0.35, RUNWAY_Y + 0.15, sceneZ, this.particleDustMat, 7, 3.2, 0.55);
      this.cameraShakeSec = 0.16;
    }

    // Gear comes down early in the approach
    const gear = smoothstep(0.08, 0.45, t / TA);
    this.landingGear.visible = gear > 0.01;
    this.landingGear.scale.set(1, Math.max(0.01, gear), 1);

    this.landingCamBlend = smoothstep(0.25, TA + TB * 0.75, t);
    this.updateLandingMessage(t);

    const snap: SimSnapshot = this.landingSnap ?? { ...finish };
    Object.assign(snap, finish);
    snap.x = x;
    snap.y = y;
    snap.z = finish.z + dz;
    snap.speed = speed;
    snap.pitchRad = pitch;
    snap.rollRad = finish.rollRad * (1 - smoothstep(0, 0.6, t / TA));
    snap.throttle = Math.max(0, 1 - t / TA) * finish.throttle;
    snap.timeMs = finish.timeMs + t * 1000;
    snap.obstaclePenaltyMs = 0;
    snap.boostTimerMs = 0;
    snap.startBoostActive = false;
    snap.magnetActive = false;
    snap.fastTravelActive = false;
    snap.shieldCharges = 0;
    snap.phase = 'finished';
    this.landingSnap = snap;

    this.render(snap);

    // Engine idles down after touchdown
    if (t >= TA) {
      this.thrusterMesh.scale.set(1, Math.max(0.05, 0.7 * (1 - (t - TA) / TB)), 1);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.resizeObserver.disconnect();

    for (const geom of this.disposableGeoms) {
      geom.dispose();
    }
    for (const mat of this.disposableMats) {
      mat.dispose();
    }
    for (const tex of this.disposableTextures) {
      tex.dispose();
    }
    this.tokenPalette.dispose();
    this.doubleTokenModel.dispose();
    this.landingMessage?.remove();
    this.landingMessage = null;

    const gl = this.renderer.getContext();
    this.renderer.dispose();
    gl.getExtension('WEBGL_lose_context')?.loseContext();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  private loadExternalModels(): void {
    void loadModel('plane', 'ij', this.planeId).then((model) => {
      if (!model || this.disposed) {
        return;
      }
      this.planeModelSlot.clear();
      this.planeModelSlot.add(model);
    });

    if (this.ghost && this.ghostModelSlot && this.ghostMat) {
      const ghostPlaneId = resolveGhostPlaneId(this.ghost.planeId, this.planeId);
      const ghostSlot = this.ghostModelSlot;
      const ghostMaterial = this.ghostMat;
      void loadModel('plane', 'ij', ghostPlaneId).then((model) => {
        if (!model || this.disposed) {
          return;
        }
        ghostSlot.clear();
        ghostSlot.add(createGhostPlaneModel(model, ghostMaterial));
      });
    }

    if (this.opponentPlaneId && this.opponentModelSlot && this.opponentMat) {
      const opponentPlaneId = this.opponentPlaneId;
      const opponentSlot = this.opponentModelSlot;
      const opponentMaterial = this.opponentMat;
      void loadModel('plane', 'ij', opponentPlaneId).then((model) => {
        if (!model || this.disposed) return;
        opponentSlot.clear();
        opponentSlot.add(createGhostPlaneModel(model, opponentMaterial));
      });
    }

    void loadModel('boost').then((model) => {
      if (!model || this.disposed) return;
      this.boostTemplate = model;
      this.replacePoolWithTemplate(this.boostPool, model);
    });

    void loadModel('magnet').then((model) => {
      if (!model || this.disposed) return;
      this.magnetTemplate = model;
      this.replacePoolWithTemplate(this.magnetPool, model);
    });

    void loadModel('repair-kit').then((model) => {
      if (!model || this.disposed) return;
      this.repairTemplate = model;
      this.replacePoolWithTemplate(this.repairPool, model);
    });
  }

  private replacePoolWithTemplate(pool: THREE.Object3D[], template: THREE.Object3D): void {
    for (let i = 0; i < pool.length; i++) {
      const oldObj = pool[i];
      const wasVisible = oldObj.visible;
      const clone = template.clone(true);
      clone.position.copy(oldObj.position);
      clone.rotation.copy(oldObj.rotation);
      clone.visible = wasVisible;
      this.scene.remove(oldObj);
      this.scene.add(clone);
      pool[i] = clone;
    }
  }

  private handleResize(): void {
    if (this.disposed) {
      return;
    }
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const aspect = width / height;

    const targetHalfWidthTan = 0.43;
    const adaptiveFovRad = 2 * Math.atan(targetHalfWidthTan / Math.max(0.38, aspect));
    this.baseFovDeg = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(adaptiveFovRad), 52, 84);

    this.camera.fov = this.baseFovDeg + this.currentFovBoostDeg;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private buildWingTrail(): WingTrail {
    const positions = new Float32Array(TRAIL_POINTS * 3);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: this.themeTrailHex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const line = new THREE.Line(geom, mat);
    line.frustumCulled = false;
    line.visible = false;

    this.disposableGeoms.push(geom);
    this.disposableMats.push(mat);
    return { line, positions, geom, mat, initialized: false };
  }

  private pushTrailPoint(trail: WingTrail, x: number, y: number, z: number): void {
    const arr = trail.positions;
    if (!trail.initialized) {
      for (let i = 0; i < TRAIL_POINTS; i++) {
        arr[i * 3] = x;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = z;
      }
      trail.initialized = true;
    } else {
      arr.copyWithin(3, 0, (TRAIL_POINTS - 1) * 3);
      arr[0] = x;
      arr[1] = y;
      arr[2] = z;
    }
    (trail.geom.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateWingTrails(snapshot: SimSnapshot, sceneZ: number, hasSpeedBoost: boolean): void {
    if (snapshot.phase !== 'racing') {
      this.leftTrail.line.visible = false;
      this.rightTrail.line.visible = false;
      return;
    }

    this.leftTrail.line.visible = true;
    this.rightTrail.line.visible = true;

    const trailColor = hasSpeedBoost
      ? 0x22e5ff
      : snapshot.doubleScoreActive
        ? 0xfacc15
        : this.themeTrailHex;
    const trailOpacity = hasSpeedBoost ? 0.85 : 0.32 + snapshot.throttle * 0.42;
    this.leftTrail.mat.color.setHex(trailColor);
    this.rightTrail.mat.color.setHex(trailColor);
    this.leftTrail.mat.opacity = trailOpacity;
    this.rightTrail.mat.opacity = trailOpacity;

    const cosR = Math.cos(snapshot.rollRad);
    const sinR = Math.sin(snapshot.rollRad);
    const dx = WINGTIP_HALF_SPAN * cosR;
    const dy = WINGTIP_HALF_SPAN * sinR;
    const trailZ = sceneZ + 0.5;

    this.pushTrailPoint(this.leftTrail, snapshot.x - dx, snapshot.y - dy, trailZ);
    this.pushTrailPoint(this.rightTrail, snapshot.x + dx, snapshot.y + dy, trailZ);
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    mat: THREE.MeshBasicMaterial,
    count: number,
    speed: number,
    maxLifeSec: number,
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) {
        continue;
      }
      const angle = (spawned / count) * Math.PI * 2 + (i % 3) * 0.35;
      const radial = speed * (0.55 + ((i * 37) % 10) * 0.05);
      p.active = true;
      p.lifeSec = maxLifeSec;
      p.maxLifeSec = maxLifeSec;
      p.vx = Math.cos(angle) * radial;
      p.vy = Math.sin(angle) * radial;
      p.vz = 4 + (spawned % 4) * 2.4;
      p.growRate = 0;
      p.mesh.material = mat;
      p.mesh.position.set(x, y, z);
      p.mesh.scale.setScalar(1);
      p.mesh.visible = true;
      spawned += 1;
    }
  }

  private spawnSmokePuff(x: number, y: number, z: number, driftSpeed: number): void {
    for (let i = 0; i < this.smokePuffs.length; i++) {
      const p = this.smokePuffs[i];
      if (p.active) {
        continue;
      }
      const jitterX = (((i * 29) % 11) - 5) * 0.14;
      const jitterY = (((i * 17) % 7) - 2) * 0.12;
      p.active = true;
      p.lifeSec = 0.62;
      p.maxLifeSec = 0.62;
      p.vx = jitterX * driftSpeed;
      p.vy = 1.6 + Math.abs(jitterY) * driftSpeed;
      p.vz = 6.5 + (i % 3) * 1.8;
      p.growRate = 2.4;
      p.mesh.position.set(x, y, z);
      p.mesh.scale.setScalar(0.55);
      p.mesh.visible = true;
      return;
    }
  }

  private triggerShockwave(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    durationSec: number,
    maxScale: number,
  ): void {
    this.shockwaveMat.color.setHex(colorHex);
    this.shockwaveMat.opacity = 0.9;
    this.shockwaveMesh.position.set(x, y, z);
    this.shockwaveMesh.scale.setScalar(0.6);
    this.shockwaveMesh.visible = true;
    this.shockwaveLifeSec = durationSec;
    this.shockwaveMaxLifeSec = durationSec;
    this.shockwaveMaxScale = maxScale;
  }

  private updateEffects(dtSec: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.lifeSec -= dtSec;
      if (p.lifeSec <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const u = p.lifeSec / p.maxLifeSec;
      p.mesh.position.x += p.vx * dtSec;
      p.mesh.position.y += p.vy * dtSec;
      p.mesh.position.z += p.vz * dtSec;
      p.mesh.scale.setScalar(Math.max(0.05, u * 1.2));
    }

    for (let i = 0; i < this.smokePuffs.length; i++) {
      const p = this.smokePuffs[i];
      if (!p.active) continue;
      p.lifeSec -= dtSec;
      if (p.lifeSec <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const progress = 1 - p.lifeSec / p.maxLifeSec;
      p.mesh.position.x += p.vx * dtSec;
      p.mesh.position.y += p.vy * dtSec;
      p.mesh.position.z += p.vz * dtSec;
      const scale = (0.55 + progress * p.growRate) * (1 - progress * 0.35);
      p.mesh.scale.setScalar(Math.max(0.1, scale));
    }

    if (this.shockwaveLifeSec > 0) {
      this.shockwaveLifeSec = Math.max(0, this.shockwaveLifeSec - dtSec);
      const progress = 1 - this.shockwaveLifeSec / this.shockwaveMaxLifeSec;
      this.shockwaveMesh.scale.setScalar(0.6 + progress * this.shockwaveMaxScale);
      this.shockwaveMat.opacity = (1 - progress) * 0.88;
      if (this.shockwaveLifeSec === 0) {
        this.shockwaveMesh.visible = false;
      }
    }
  }

  private buildPrimitivePlane(): {
    root: THREE.Group;
    visual: THREE.Group;
    modelSlot: THREE.Group;
    thruster: THREE.Mesh;
    thrusterMat: THREE.MeshBasicMaterial;
    shieldBubble: THREE.Mesh;
    magnetRing: THREE.Mesh;
    doubleScoreRing: THREE.Mesh;
    fastTravelRing: THREE.Mesh;
  } {
    const root = new THREE.Group();
    const visual = new THREE.Group();
    visual.rotation.y = Math.PI;

    const modelSlot = new THREE.Group();
    visual.add(modelSlot);

    const bodyGeom = new THREE.ConeGeometry(0.36, 2.2, 6);
    bodyGeom.rotateX(Math.PI / 2);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.3,
      metalness: 0.35,
    });
    const body = new THREE.Mesh(bodyGeom, bodyMat);
    modelSlot.add(body);

    const wingAccent = this.theme.gradient[0] ?? this.theme.accent;
    const wingGeom = new THREE.BoxGeometry(2.1, 0.08, 0.72);
    const wingMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(wingAccent),
      emissive: new THREE.Color(wingAccent),
      emissiveIntensity: 0.25,
      roughness: 0.35,
      metalness: 0.3,
    });
    const wings = new THREE.Mesh(wingGeom, wingMat);
    wings.position.set(0, -0.02, -0.2);
    modelSlot.add(wings);

    const tailGeom = new THREE.BoxGeometry(0.08, 0.55, 0.48);
    const tail = new THREE.Mesh(tailGeom, wingMat);
    tail.position.set(0, 0.28, -0.85);
    modelSlot.add(tail);

    const cockpitGeom = new THREE.BoxGeometry(0.28, 0.22, 0.55);
    const cockpitMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.4,
      roughness: 0.15,
      metalness: 0.7,
    });
    const cockpit = new THREE.Mesh(cockpitGeom, cockpitMat);
    cockpit.position.set(0, 0.18, 0.15);
    modelSlot.add(cockpit);

    const thrusterGeom = new THREE.ConeGeometry(0.2, 0.65, 6);
    thrusterGeom.rotateX(-Math.PI / 2);
    const thrusterMat = new THREE.MeshBasicMaterial({ color: 0xff9f1c });
    const thruster = new THREE.Mesh(thrusterGeom, thrusterMat);
    thruster.position.set(0, 0, -1.25);
    visual.add(thruster);

    // ChatGPT shield bubble
    const shieldGeom = new THREE.IcosahedronGeometry(1.35, 1);
    const shieldMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.38,
    });
    const shieldBubble = new THREE.Mesh(shieldGeom, shieldMat);
    shieldBubble.visible = false;
    root.add(shieldBubble);

    // Magnet aura ring (Copilot boost or track magnet powerup)
    const magnetGeom = new THREE.TorusGeometry(1.45, 0.06, 6, 24);
    const magnetMat = new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.7,
    });
    const magnetRing = new THREE.Mesh(magnetGeom, magnetMat);
    magnetRing.visible = false;
    root.add(magnetRing);

    // Double-score golden halo ring
    const doubleGeom = new THREE.TorusGeometry(1.68, 0.08, 6, 24);
    const doubleMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.8,
    });
    const doubleScoreRing = new THREE.Mesh(doubleGeom, doubleMat);
    doubleScoreRing.visible = false;
    root.add(doubleScoreRing);

    // Gemini fast-travel violet aura ring
    const fastGeom = new THREE.TorusGeometry(1.3, 0.06, 6, 18);
    const fastMat = new THREE.MeshBasicMaterial({
      color: 0xc084fc,
      transparent: true,
      opacity: 0.65,
    });
    const fastTravelRing = new THREE.Mesh(fastGeom, fastMat);
    fastTravelRing.visible = false;
    root.add(fastTravelRing);

    this.disposableGeoms.push(
      bodyGeom,
      wingGeom,
      tailGeom,
      cockpitGeom,
      thrusterGeom,
      shieldGeom,
      magnetGeom,
      doubleGeom,
      fastGeom,
    );
    this.disposableMats.push(
      bodyMat,
      wingMat,
      cockpitMat,
      thrusterMat,
      shieldMat,
      magnetMat,
      doubleMat,
      fastMat,
    );

    root.add(visual);
    return {
      root,
      visual,
      modelSlot,
      thruster,
      thrusterMat,
      shieldBubble,
      magnetRing,
      doubleScoreRing,
      fastTravelRing,
    };
  }

  private buildGhostPlane(
    ghost: Pick<Ghost, 'nickname' | 'agent'>,
    style: PlaneStyle = GHOST_STYLE,
  ): {
    root: THREE.Group;
    visual: THREE.Group;
    modelSlot: THREE.Group;
    ghostMat: THREE.MeshStandardMaterial;
  } {
    const root = new THREE.Group();
    const visual = new THREE.Group();
    visual.rotation.y = Math.PI;

    const modelSlot = new THREE.Group();
    visual.add(modelSlot);

    const ghostMat = new THREE.MeshStandardMaterial({
      color: style.color,
      emissive: style.emissive,
      emissiveIntensity: style.emissiveIntensity,
      transparent: style.opacity < 1,
      opacity: style.opacity,
      depthWrite: style.opacity >= 1,
      roughness: 0.25,
      metalness: 0.2,
    });

    const bodyGeom = new THREE.ConeGeometry(0.36, 2.2, 6);
    bodyGeom.rotateX(Math.PI / 2);
    const body = new THREE.Mesh(bodyGeom, ghostMat);
    modelSlot.add(body);

    const wingGeom = new THREE.BoxGeometry(2.1, 0.08, 0.72);
    const wings = new THREE.Mesh(wingGeom, ghostMat);
    wings.position.set(0, -0.02, -0.2);
    modelSlot.add(wings);

    const tailGeom = new THREE.BoxGeometry(0.08, 0.55, 0.48);
    const tail = new THREE.Mesh(tailGeom, ghostMat);
    tail.position.set(0, 0.28, -0.85);
    modelSlot.add(tail);

    const labelTex = createGhostLabelTexture(
      ghost.nickname,
      ghost.agent,
      style.tag,
      style.labelAccent,
      style.labelBorder,
    );
    const labelMat = new THREE.SpriteMaterial({
      map: labelTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    const label = new THREE.Sprite(labelMat);
    label.position.set(0, 1.55, 0);
    label.scale.set(3.4, 0.85, 1);

    this.disposableGeoms.push(bodyGeom, wingGeom, tailGeom);
    this.disposableMats.push(ghostMat, labelMat);
    this.disposableTextures.push(labelTex);

    root.add(visual);
    root.add(label);
    return { root, visual, modelSlot, ghostMat };
  }

  private buildGuideRails(): THREE.Group {
    const group = new THREE.Group();
    const halfGrid = CELL_SIZE * 1.5;
    const railLength = VISIBLE_AHEAD + 20;

    const positions: number[] = [];
    const coords = [-halfGrid, -CELL_SIZE * 0.5, CELL_SIZE * 0.5, halfGrid];
    for (const x of coords) {
      for (const y of coords) {
        const isOuter = Math.abs(x) === halfGrid || Math.abs(y) === halfGrid;
        if (!isOuter) continue;
        positions.push(x, y, 10, x, y, -railLength);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.14,
    });
    const lines = new THREE.LineSegments(geom, mat);
    group.add(lines);

    this.disposableGeoms.push(geom);
    this.disposableMats.push(mat);
    return group;
  }

  private buildTunnelRings(): void {
    const half = CELL_SIZE * 1.5;
    const div = CELL_SIZE * 0.5;

    const pts = [
      -half, -half, 0, -half, half, 0,
      -div, -half, 0, -div, half, 0,
      div, -half, 0, div, half, 0,
      half, -half, 0, half, half, 0,
      -half, -half, 0, half, -half, 0,
      -half, -div, 0, half, -div, 0,
      -half, div, 0, half, div, 0,
      -half, half, 0, half, half, 0,
    ];

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.18,
    });

    this.disposableGeoms.push(geom);
    this.disposableMats.push(mat);

    for (let i = 0; i < TUNNEL_RING_COUNT; i++) {
      const ring = new THREE.LineSegments(geom, mat);
      this.scene.add(ring);
      this.tunnelRings.push(ring);
    }
  }

  private buildCellHighlight(): THREE.LineSegments {
    const h = CELL_SIZE * 0.46;
    const pts = [
      -h, -h, 0, h, -h, 0,
      h, -h, 0, h, h, 0,
      h, h, 0, -h, h, 0,
      -h, h, 0, -h, -h, 0,
    ];
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color(this.theme.accent),
      transparent: true,
      opacity: 0.58,
    });
    this.disposableGeoms.push(geom);
    this.disposableMats.push(mat);
    return new THREE.LineSegments(geom, mat);
  }

  private buildFinishGate(): void {
    const gateZ = simToSceneZ(this.track.length_z);
    const half = CELL_SIZE * 1.65;
    const pillarGeom = new THREE.BoxGeometry(0.45, half * 2 + 0.6, 0.45);
    const barGeom = new THREE.BoxGeometry(half * 2 + 0.9, 0.5, 0.5);
    const gateMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(this.theme.accent),
      emissive: new THREE.Color(this.theme.accent),
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.4,
    });

    const leftPillar = new THREE.Mesh(pillarGeom, gateMat);
    leftPillar.position.set(-half, 0, gateZ);
    const rightPillar = new THREE.Mesh(pillarGeom, gateMat);
    rightPillar.position.set(half, 0, gateZ);
    const topBar = new THREE.Mesh(barGeom, gateMat);
    topBar.position.set(0, half + 0.2, gateZ);
    const bottomBar = new THREE.Mesh(barGeom, gateMat);
    bottomBar.position.set(0, -half - 0.2, gateZ);

    this.scene.add(leftPillar, rightPillar, topBar, bottomBar);
    this.disposableGeoms.push(pillarGeom, barGeom);
    this.disposableMats.push(gateMat);
  }

  /**
   * Sky-written message: large, widely tracked letters over the sky, blended with `screen` and capped at
   * LANDING_MESSAGE_OPACITY so it reads as part of the scenery rather than a UI banner. HTML keeps it crisp.
   */
  private updateLandingMessage(tSec: number): void {
    if (!this.landingMessage) {
      if (getComputedStyle(this.container).position === 'static') {
        this.container.style.position = 'relative';
      }
      const c0 = this.theme.gradient[0] ?? this.theme.accent;
      const c1 = this.theme.gradient[this.theme.gradient.length - 1] ?? this.theme.accent;
      // Size from the game's own width (the container may be narrower than the window), so both lines fit.
      const w = this.container.clientWidth || 390;
      const topPx = Math.round(Math.min(30, Math.max(13, w * 0.05)));
      const bottomPx = Math.round(Math.min(64, Math.max(24, w * 0.078)));

      const el = document.createElement('div');
      el.setAttribute('role', 'status');
      el.style.cssText = [
        'position:absolute',
        'left:0',
        'right:0',
        'top:11%',
        'display:flex',
        'flex-direction:column',
        'align-items:center',
        'gap:0.5em',
        'pointer-events:none',
        'text-align:center',
        'text-transform:uppercase',
        'font-family:system-ui,-apple-system,"Segoe UI",sans-serif',
        'line-height:1',
        'mix-blend-mode:screen',
        'opacity:0',
        'transform:translateY(10px) scale(1.04)',
        'filter:blur(3px)',
        'transition:opacity 1400ms ease-out, transform 2200ms cubic-bezier(.2,.7,.2,1), filter 1400ms ease-out',
        'z-index:5',
      ].join(';');

      const top = document.createElement('div');
      top.textContent = LANDING_MESSAGE_TOP;
      top.style.cssText = [
        `font-size:${topPx}px`,
        'font-weight:500',
        'letter-spacing:0.32em',
        'padding-left:0.32em', // balance the trailing tracking so the line stays centred
        'white-space:nowrap',
        'color:#ffffff',
        'text-shadow:0 0 14px rgba(255,255,255,0.9)',
      ].join(';');

      const rule = document.createElement('div');
      rule.style.cssText = `width:${Math.round(w * 0.42)}px;height:1px;background:linear-gradient(90deg,transparent,#fff,transparent)`;

      const bottom = document.createElement('div');
      bottom.textContent = LANDING_MESSAGE_BOTTOM;
      bottom.style.cssText = [
        `font-size:${bottomPx}px`,
        'font-weight:800',
        'letter-spacing:0.14em',
        'padding-left:0.14em',
        'white-space:nowrap',
        `background:linear-gradient(90deg,#ffffff 0%,${c0} 45%,${c1} 100%)`,
        '-webkit-background-clip:text',
        'background-clip:text',
        'color:transparent',
        `filter:drop-shadow(0 0 18px ${c1})`,
      ].join(';');

      el.append(top, rule, bottom);
      this.container.appendChild(el);
      this.landingMessage = el;
    }
    if (tSec >= 0.3 && this.landingMessage.style.opacity !== String(LANDING_MESSAGE_OPACITY)) {
      this.landingMessage.style.opacity = String(LANDING_MESSAGE_OPACITY);
      this.landingMessage.style.transform = 'translateY(0) scale(1)';
      this.landingMessage.style.filter = 'blur(0)';
    }
  }

  private buildLandingGear(): THREE.Group {
    const gear = new THREE.Group();
    const strutGeom = new THREE.CylinderGeometry(0.035, 0.035, 0.34, 6);
    strutGeom.translate(0, -0.17, 0); // hinge at the top so scale.y retracts it
    const wheelGeom = new THREE.CylinderGeometry(0.1, 0.1, 0.07, 10);
    wheelGeom.rotateZ(Math.PI / 2);
    const strutMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5, metalness: 0.6 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

    // Visual model space: nose toward +Z
    const legs: Array<[number, number, number]> = [
      [0, -0.3, 0.75], // nose gear
      [-0.42, -0.22, -0.25],
      [0.42, -0.22, -0.25],
    ];
    for (const [lx, ly, lz] of legs) {
      const strut = new THREE.Mesh(strutGeom, strutMat);
      strut.position.set(lx, ly, lz);
      const wheel = new THREE.Mesh(wheelGeom, wheelMat);
      wheel.position.set(0, -0.36, 0);
      strut.add(wheel);
      gear.add(strut);
    }
    gear.visible = false;
    this.disposableGeoms.push(strutGeom, wheelGeom);
    this.disposableMats.push(strutMat, wheelMat);
    return gear;
  }

  private buildRunway(): void {
    const startSimZ = this.track.length_z + RUNWAY_START_OFFSET;
    const centerSceneZ = simToSceneZ(startSimZ + RUNWAY_LENGTH / 2);

    // Ground far below the runway so it doesn't float in the sky
    const groundGeom = new THREE.PlaneGeometry(260, RUNWAY_LENGTH + 120);
    groundGeom.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(this.theme.background).lerp(new THREE.Color(0x334155), 0.35),
      roughness: 1,
    });
    const ground = new THREE.Mesh(groundGeom, groundMat);
    ground.position.set(0, RUNWAY_Y - 0.05, centerSceneZ + 30);

    // Asphalt with edge lines + center dashes drawn into a repeating texture
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#2a2e35';
      ctx.fillRect(0, 0, 64, 128);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(2, 0, 3, 128);
      ctx.fillRect(59, 0, 3, 128);
      ctx.fillRect(30, 0, 4, 64);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, RUNWAY_LENGTH / 14);
    tex.anisotropy = 4;
    const runwayGeom = new THREE.PlaneGeometry(RUNWAY_WIDTH, RUNWAY_LENGTH);
    runwayGeom.rotateX(-Math.PI / 2);
    const runwayMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
    const runway = new THREE.Mesh(runwayGeom, runwayMat);
    runway.position.set(0, RUNWAY_Y, centerSceneZ);

    // Threshold "piano keys" at the runway start
    const keyGeom = new THREE.PlaneGeometry(0.55, 5);
    keyGeom.rotateX(-Math.PI / 2);
    const keyMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const keys = new THREE.InstancedMesh(keyGeom, keyMat, 10);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 10; i++) {
      const kx = (i < 5 ? -3.6 : 0.85) + (i % 5) * 0.68;
      m.makeTranslation(kx, RUNWAY_Y + 0.02, simToSceneZ(startSimZ + 4));
      keys.setMatrixAt(i, m);
    }

    // Edge lights in the theme accent
    const lightCount = Math.floor(RUNWAY_LENGTH / 9);
    const lightGeom = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    const lightMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.theme.accent) });
    const lights = new THREE.InstancedMesh(lightGeom, lightMat, lightCount * 2);
    for (let i = 0; i < lightCount; i++) {
      const lz = simToSceneZ(startSimZ + i * 9);
      m.makeTranslation(-RUNWAY_WIDTH / 2 - 0.35, RUNWAY_Y + 0.12, lz);
      lights.setMatrixAt(i * 2, m);
      m.makeTranslation(RUNWAY_WIDTH / 2 + 0.35, RUNWAY_Y + 0.12, lz);
      lights.setMatrixAt(i * 2 + 1, m);
    }

    this.scene.add(ground, runway, keys, lights);
    this.disposableGeoms.push(groundGeom, runwayGeom, keyGeom, lightGeom);
    this.disposableMats.push(groundMat, runwayMat, keyMat, lightMat);
    this.disposableTextures.push(tex);
  }

  private buildAdBillboard(): void {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const c0 = this.theme.gradient[0] ?? this.theme.accent;
      const c1 = this.theme.gradient[this.theme.gradient.length - 1] ?? this.theme.accent;
      ctx.fillStyle = '#0b0d12';
      ctx.fillRect(0, 0, 512, 256);
      const border = ctx.createLinearGradient(0, 0, 512, 256);
      border.addColorStop(0, c0);
      border.addColorStop(1, c1);
      ctx.strokeStyle = border;
      ctx.lineWidth = 14;
      ctx.strokeRect(7, 7, 498, 242);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = border;
      ctx.font = 'bold 116px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(AD_TITLE, 256, 104);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 38px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(AD_TAGLINE, 256, 198);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;

    const boardW = 16;
    const boardH = 8;
    const boardGeom = new THREE.PlaneGeometry(boardW, boardH);
    const boardMat = new THREE.MeshBasicMaterial({ map: tex, fog: false });
    const board = new THREE.Mesh(boardGeom, boardMat);
    const poleGeom = new THREE.BoxGeometry(0.35, 6, 0.35);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 });

    const group = new THREE.Group();
    board.position.set(0, 6 + boardH / 2, 0);
    const poleL = new THREE.Mesh(poleGeom, poleMat);
    poleL.position.set(-boardW / 3, 3, -0.2);
    const poleR = new THREE.Mesh(poleGeom, poleMat);
    poleR.position.set(boardW / 3, 3, -0.2);
    group.add(board, poleL, poleR);
    group.position.set(-10.5, RUNWAY_Y, simToSceneZ(this.track.length_z + AD_BILLBOARD_OFFSET_Z));
    group.rotation.y = 0.28; // angled toward the runway

    this.scene.add(group);
    this.disposableGeoms.push(boardGeom, poleGeom);
    this.disposableMats.push(boardMat, poleMat);
    this.disposableTextures.push(tex);
  }

  private preallocatePool(
    pool: THREE.Object3D[],
    geom: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    count: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geom, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      pool.push(mesh);
    }
  }

  private preallocateTemplatePool(
    pool: THREE.Object3D[],
    template: THREE.Object3D,
    count: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const clone = template.clone(true);
      clone.visible = false;
      this.scene.add(clone);
      pool.push(clone);
    }
  }

  private createRepairCross(): THREE.Group {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(this.repairBarHGeom, this.repairPickupMat));
    g.add(new THREE.Mesh(this.repairBarVGeom, this.repairPickupMat));
    return g;
  }

  private preallocateRepairPool(count: number): void {
    for (let i = 0; i < count; i++) {
      const g = this.createRepairCross();
      g.visible = false;
      this.scene.add(g);
      this.repairPool.push(g);
    }
  }

  private createRoadblockEntry(): RoadblockPoolEntry {
    const group = new THREE.Group();
    const blockMesh = new THREE.Mesh(this.unitBoxGeom, this.variantBlockMats['syntax-error']);
    const labelMesh = new THREE.Mesh(this.unitLabelGeom, this.variantLabelMats['syntax-error']);
    group.add(blockMesh, labelMesh);
    group.visible = false;
    this.scene.add(group);
    return { group, blockMesh, labelMesh };
  }

  private preallocateRoadblockPool(count: number): void {
    for (let i = 0; i < count; i++) {
      this.roadblockPool.push(this.createRoadblockEntry());
    }
  }

  private borrowRoadblock(index: number): RoadblockPoolEntry {
    if (index < this.roadblockPool.length) {
      return this.roadblockPool[index];
    }
    const entry = this.createRoadblockEntry();
    this.roadblockPool.push(entry);
    return entry;
  }

  private borrowFromPool(
    pool: THREE.Object3D[],
    index: number,
    geom: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    template: THREE.Object3D | null,
  ): THREE.Object3D {
    if (index < pool.length) {
      return pool[index];
    }
    const obj = template ? template.clone(true) : new THREE.Mesh(geom, mat);
    this.scene.add(obj);
    pool.push(obj);
    return obj;
  }

  private borrowRepair(index: number): THREE.Object3D {
    if (index < this.repairPool.length) {
      return this.repairPool[index];
    }
    const obj = this.repairTemplate ? this.repairTemplate.clone(true) : this.createRepairCross();
    this.scene.add(obj);
    this.repairPool.push(obj);
    return obj;
  }

  private updateVisibleObjects(
    planeSimZ: number,
    timeMs: number,
    planeX: number,
    planeY: number,
    magnetPullRadius: number,
  ): void {
    const minZ = planeSimZ - VISIBLE_BEHIND;
    const maxZ = planeSimZ + VISIBLE_AHEAD;
    const spinRad = timeMs * 0.003;

    // 1. Grouped 1x1 / 2x1 / 1x2 / 2x2 dev roadblocks
    while (
      this.roadblockWindowIdx < this.roadblocks.length &&
      this.roadblocks[this.roadblockWindowIdx].z < minZ
    ) {
      this.roadblockWindowIdx += 1;
    }

    let usedRoadblocks = 0;
    for (let i = this.roadblockWindowIdx; i < this.roadblocks.length; i++) {
      const rb = this.roadblocks[i];
      if (rb.z > maxZ) break;

      const entry = this.borrowRoadblock(usedRoadblocks++);
      const w = rb.spanCols * CELL_SIZE - 0.55;
      const h = rb.spanLevels * CELL_SIZE - 0.55;
      const depth = 1.55;

      entry.group.visible = true;
      entry.group.position.set(rb.cx, rb.cy, simToSceneZ(rb.z));
      entry.blockMesh.material = this.variantBlockMats[rb.variant];
      entry.blockMesh.scale.set(w, h, depth);

      entry.labelMesh.material = this.variantLabelMats[rb.variant];
      const labelW = Math.min(w * 0.92, 4.4);
      const labelH = Math.min(h * 0.78, labelW * 0.625);
      entry.labelMesh.scale.set(labelW, labelH, 1);
      entry.labelMesh.position.set(0, 0, depth * 0.5 + 0.03);
    }

    for (let i = usedRoadblocks; i < this.roadblockPool.length; i++) {
      this.roadblockPool[i].group.visible = false;
    }

    // 2. Coins, speed boosts, and v2 powerups (magnet, double-score, repair-kit)
    while (
      this.pickupWindowIdx < this.pickups.length &&
      this.pickups[this.pickupWindowIdx].z < minZ
    ) {
      this.pickupWindowIdx += 1;
    }

    let usedCoins = 0;
    let usedBoosts = 0;
    let usedMagnets = 0;
    let usedDoubles = 0;
    let usedRepairs = 0;

    for (let i = this.pickupWindowIdx; i < this.pickups.length; i++) {
      const obj = this.pickups[i];
      if (obj.z > maxZ) break;
      if (this.collectedIds.has(obj.id)) continue;

      const ox = cellToWorld(obj.col);
      const oy = cellToWorld(obj.level);
      const oz = simToSceneZ(obj.z);

      if (obj.type === 'coin') {
        const tokenMaterials = this.tokenPalette.getMaterialsForCoin(obj.id);
        const mesh = this.borrowFromPool(
          this.coinPool,
          usedCoins++,
          this.tokenPalette.geometry,
          tokenMaterials,
          null,
        );
        if (mesh instanceof THREE.Mesh) {
          mesh.material = tokenMaterials;
        }
        let renderX = ox;
        let renderY = oy + Math.sin(timeMs * 0.004 + i) * 0.14;
        const aheadZ = obj.z - planeSimZ;
        if (
          magnetPullRadius > 0 &&
          aheadZ >= 0 &&
          aheadZ < 5 &&
          Math.hypot(ox - planeX, oy - planeY) <= magnetPullRadius
        ) {
          const proximity = 1 - aheadZ / 5;
          const pull = proximity * proximity * 0.9;
          renderX = ox + (planeX - ox) * pull;
          renderY = renderY + (planeY - renderY) * pull;
        }
        mesh.visible = true;
        mesh.position.set(renderX, renderY, oz);
        mesh.rotation.set(0.12 * Math.sin(timeMs * 0.002 + i), spinRad * 0.72 + i * 0.45, 0);
      } else if (obj.type === 'boost') {
        const mesh = this.borrowFromPool(
          this.boostPool,
          usedBoosts++,
          this.boostGeom,
          this.boostMat,
          this.boostTemplate,
        );
        mesh.visible = true;
        mesh.position.set(ox, oy, oz);
        mesh.rotation.set(0, 0, spinRad * 1.1);
      } else if (obj.type === 'magnet') {
        const mesh = this.borrowFromPool(
          this.magnetPool,
          usedMagnets++,
          this.magnetPickupGeom,
          this.magnetPickupMat,
          this.magnetTemplate,
        );
        mesh.visible = true;
        mesh.position.set(ox, oy + Math.sin(timeMs * 0.004 + i) * 0.12, oz);
        mesh.rotation.set(0.14 * Math.sin(timeMs * 0.003 + i), spinRad * 1.1, 0);
      } else if (obj.type === 'double-score') {
        const mesh = this.borrowFromPool(
          this.doublePool,
          usedDoubles++,
          this.doublePickupGeom,
          this.doublePickupMat,
          this.doubleTemplate,
        );
        mesh.visible = true;
        mesh.position.set(ox, oy + Math.sin(timeMs * 0.004 + i) * 0.14, oz);
        mesh.rotation.set(0.08 * Math.sin(timeMs * 0.003 + i), spinRad * 1.15, 0);
      } else if (obj.type === 'repair-kit') {
        const mesh = this.borrowRepair(usedRepairs++);
        mesh.visible = true;
        mesh.position.set(ox, oy + Math.sin(timeMs * 0.004 + i) * 0.12, oz);
        mesh.rotation.set(0, spinRad * 0.9, 0);
      }
    }

    for (let i = usedCoins; i < this.coinPool.length; i++) this.coinPool[i].visible = false;
    for (let i = usedBoosts; i < this.boostPool.length; i++) this.boostPool[i].visible = false;
    for (let i = usedMagnets; i < this.magnetPool.length; i++) this.magnetPool[i].visible = false;
    for (let i = usedDoubles; i < this.doublePool.length; i++) this.doublePool[i].visible = false;
    for (let i = usedRepairs; i < this.repairPool.length; i++) this.repairPool[i].visible = false;
  }
}
