import * as THREE from 'three';
import { CELL_SIZE } from '../../shared/constants';
import { positionAt } from '../../shared/scoring';
import type { Ghost, Theme, ThemeId, TrackData, TrackObject } from '../../shared/types';
import { cellToWorld, type SimSnapshot } from './simulation';

const VISIBLE_AHEAD = 220;
const VISIBLE_BEHIND = 10;
const TUNNEL_RING_SPACING = 25;
const TUNNEL_RING_COUNT = 10;

// Fallback themes until Osoba 2 delivers src/themes/index.ts in Phase 3
const FALLBACK_THEMES: Record<string, Theme> = {
  pycharm: {
    id: 'pycharm',
    name: 'PyCharm',
    gradient: ['#0d1821', '#163832', '#21d789'],
    background: '#0d1821',
    accent: '#fcf84a',
  },
  intellij: {
    id: 'intellij',
    name: 'IntelliJ IDEA',
    gradient: ['#120e24', '#3b1557', '#fe315d'],
    background: '#120e24',
    accent: '#ff8a3d',
  },
  webstorm: {
    id: 'webstorm',
    name: 'WebStorm',
    gradient: ['#0b1628', '#0d3b66', '#00cdd7'],
    background: '#0b1628',
    accent: '#fce94f',
  },
  goland: {
    id: 'goland',
    name: 'GoLand',
    gradient: ['#111226', '#2c2268', '#087cfa'],
    background: '#111226',
    accent: '#30e3ca',
  },
};

const DEFAULT_THEME: Theme = FALLBACK_THEMES.pycharm;

function resolveTheme(themeId: ThemeId): Theme {
  return FALLBACK_THEMES[themeId] ?? DEFAULT_THEME;
}

/**
 * Maps simulation coordinates (x: left=-3..right=+3, y: bottom=-3..top=+3, z: forward 0..length_z)
 * into Three.js right-handed space where camera looks toward -Z, so -X is screen-left and +X is screen-right.
 */
function simToSceneZ(simZ: number): number {
  return -simZ;
}

function createGradientTexture(colors: string[]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    if (colors.length <= 1) {
      grad.addColorStop(0, colors[0] ?? '#0d1821');
      grad.addColorStop(1, colors[0] ?? '#0d1821');
    } else {
      colors.forEach((c, idx) => {
        grad.addColorStop(idx / (colors.length - 1), c);
      });
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function createGhostLabelTexture(nickname: string, agent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Pill background
    const padX = 16;
    const padY = 12;
    const w = canvas.width - padX * 2;
    const h = canvas.height - padY * 2;
    const r = 20;
    ctx.fillStyle = 'rgba(10, 18, 34, 0.72)';
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.75)';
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

    // Nickname + agent tag
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e0f2fe';
    ctx.font = '700 30px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(nickname.slice(0, 16), canvas.width / 2, canvas.height / 2 - 11);

    ctx.fillStyle = '#7dd3fc';
    ctx.font = '600 18px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`GHOST · ${agent}`, canvas.width / 2, canvas.height / 2 + 19);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export class RaceScene {
  private readonly container: HTMLElement;
  private readonly track: TrackData;
  private readonly ghost: Ghost | null;
  private readonly theme: Theme;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly bgTexture: THREE.CanvasTexture;

  private readonly planeRoot: THREE.Group;
  private readonly planeVisual: THREE.Group;
  private readonly thrusterMesh: THREE.Mesh;
  private readonly thrusterMat: THREE.MeshBasicMaterial;
  private readonly shieldBubble: THREE.Mesh;
  private readonly magnetRing: THREE.Mesh;
  private readonly fastTravelRing: THREE.Mesh;
  private readonly cellHighlight: THREE.LineSegments;

  // Optional ghost airplane & floating nickname label
  private readonly ghostRoot: THREE.Group | null = null;
  private readonly ghostVisual: THREE.Group | null = null;

  private readonly tunnelRings: THREE.LineSegments[] = [];
  private readonly railGroup: THREE.Group;

  // Shared geometries & materials for pooled track objects (zero per-frame allocation)
  private readonly coinGeom: THREE.OctahedronGeometry;
  private readonly coinMat: THREE.MeshStandardMaterial;
  private readonly obstacleGeom: THREE.BoxGeometry;
  private readonly obstacleMat: THREE.MeshStandardMaterial;
  private readonly boostGeom: THREE.TorusGeometry;
  private readonly boostMat: THREE.MeshStandardMaterial;

  private readonly coinPool: THREE.Mesh[] = [];
  private readonly obstaclePool: THREE.Mesh[] = [];
  private readonly boostPool: THREE.Mesh[] = [];
  private readonly collectedCoins = new Set<string>();

  private readonly resizeObserver: ResizeObserver;
  private readonly disposableGeoms: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];
  private readonly disposableTextures: THREE.Texture[] = [];

  private windowStartIdx = 0;
  private disposed = false;

  constructor(container: HTMLElement, track: TrackData, themeId: ThemeId, ghost: Ghost | null) {
    this.container = container;
    this.track = track;
    this.ghost = ghost;
    this.theme = resolveTheme(themeId);

    this.scene = new THREE.Scene();
    this.bgTexture = createGradientTexture(this.theme.gradient);
    this.disposableTextures.push(this.bgTexture);
    this.scene.background = this.bgTexture;
    this.scene.fog = new THREE.Fog(new THREE.Color(this.theme.background), 110, VISIBLE_AHEAD + 30);

    this.camera = new THREE.PerspectiveCamera(68, 9 / 16, 0.5, VISIBLE_AHEAD + 80);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = false; // Disabled for 60 FPS on mid-range Android
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';

    this.container.style.touchAction = 'none';
    this.container.appendChild(this.renderer.domElement);

    // Lighting (no shadows)
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.15);
    this.scene.add(hemiLight);
    const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
    dirLight.position.set(10, 18, 12);
    this.scene.add(dirLight);

    // Build 3x3 corridor grid & moving depth rings
    this.railGroup = this.buildGuideRails();
    this.scene.add(this.railGroup);
    this.buildTunnelRings();
    this.buildFinishGate();

    // Cell highlight frame showing current plane cell on the 3x3 grid
    this.cellHighlight = this.buildCellHighlight();
    this.scene.add(this.cellHighlight);

    // Build primitive player plane + agent boost visuals
    const plane = this.buildPrimitivePlane();
    this.planeRoot = plane.root;
    this.planeVisual = plane.visual;
    this.thrusterMesh = plane.thruster;
    this.thrusterMat = plane.thrusterMat;
    this.shieldBubble = plane.shieldBubble;
    this.magnetRing = plane.magnetRing;
    this.fastTravelRing = plane.fastTravelRing;
    this.scene.add(this.planeRoot);

    // Build semi-transparent ghost airplane (~40% opacity) if ghost exists
    if (this.ghost && this.ghost.path.length >= 4) {
      const ghostRig = this.buildGhostPlane(this.ghost);
      this.ghostRoot = ghostRig.root;
      this.ghostVisual = ghostRig.visual;
      this.scene.add(this.ghostRoot);
    }

    // Shared track object geometries & materials
    this.coinGeom = new THREE.OctahedronGeometry(0.65, 0);
    this.coinMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(this.theme.accent),
      emissive: new THREE.Color(this.theme.accent),
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.6,
    });

    this.obstacleGeom = new THREE.BoxGeometry(1.7, 1.7, 1.7);
    this.obstacleMat = new THREE.MeshStandardMaterial({
      color: 0xff3b5c,
      emissive: 0x6b0f1a,
      emissiveIntensity: 0.45,
      roughness: 0.4,
      metalness: 0.2,
    });

    this.boostGeom = new THREE.TorusGeometry(0.95, 0.2, 8, 18);
    this.boostMat = new THREE.MeshStandardMaterial({
      color: 0x22e5ff,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.6,
      roughness: 0.2,
      metalness: 0.5,
    });

    this.disposableGeoms.push(this.coinGeom, this.obstacleGeom, this.boostGeom);
    this.disposableMats.push(this.coinMat, this.obstacleMat, this.boostMat);

    // Pre-allocate object pools
    this.preallocatePool(this.coinPool, this.coinGeom, this.coinMat, 40);
    this.preallocatePool(this.obstaclePool, this.obstacleGeom, this.obstacleMat, 32);
    this.preallocatePool(this.boostPool, this.boostGeom, this.boostMat, 12);

    this.handleResize();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
  }

  markCoinsCollected(ids: string[]): void {
    for (const id of ids) {
      this.collectedCoins.add(id);
    }
  }

  render(snapshot: SimSnapshot): void {
    if (this.disposed) {
      return;
    }

    const sceneZ = simToSceneZ(snapshot.z);

    // Update player plane transform
    this.planeRoot.position.set(snapshot.x, snapshot.y, sceneZ);
    this.planeVisual.rotation.set(snapshot.pitchRad, Math.PI, snapshot.rollRad);

    // Blink plane while slowed by obstacle penalty
    if (snapshot.obstaclePenaltyMs > 0) {
      const blinkOn = Math.floor(snapshot.obstaclePenaltyMs / 75) % 2 === 0;
      this.planeVisual.visible = blinkOn;
    } else {
      this.planeVisual.visible = true;
    }

    // Scale & tint thruster flame based on throttle / track boost / agent start boost
    const hasSpeedBoost = snapshot.boostTimerMs > 0 || snapshot.startBoostActive;
    const flameScale = 0.7 + snapshot.throttle * 0.9 + (hasSpeedBoost ? 0.65 : 0);
    this.thrusterMesh.scale.set(1, flameScale, 1);
    this.thrusterMat.color.setHex(hasSpeedBoost ? 0x22e5ff : 0xff9f1c);

    // Agent boost visual indicators
    this.shieldBubble.visible = snapshot.shieldCharges > 0;
    this.magnetRing.visible = snapshot.magnetActive;
    if (snapshot.magnetActive) {
      const pulse = 1 + Math.sin(snapshot.timeMs * 0.012) * 0.14;
      this.magnetRing.scale.set(pulse, pulse, 1);
      this.magnetRing.rotation.z = snapshot.timeMs * 0.004;
    }
    this.fastTravelRing.visible = snapshot.fastTravelActive;
    if (snapshot.fastTravelActive) {
      this.fastTravelRing.rotation.z = -snapshot.timeMs * 0.006;
    }

    // Update ghost airplane from preloaded GhostPath via shared/scoring positionAt
    if (this.ghost && this.ghostRoot && this.ghostVisual) {
      const ghostT = snapshot.phase === 'countdown' ? 0 : snapshot.timeMs;
      const gPos = positionAt(this.ghost.path, ghostT);
      this.ghostRoot.position.set(gPos.x, gPos.y, simToSceneZ(gPos.z));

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

    // Move cell highlight ring with the plane along Z, snapped to target cell
    this.cellHighlight.position.set(
      cellToWorld(snapshot.col),
      cellToWorld(snapshot.level),
      sceneZ,
    );

    // Move longitudinal guide rails along with plane
    this.railGroup.position.z = sceneZ;

    // Recycle 3x3 cross-section rings ahead of plane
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

    // Update visible track objects using pre-allocated pools
    this.updateVisibleObjects(snapshot.z, snapshot.timeMs);

    // Oblique behind-and-above camera tracking
    const camX = snapshot.x * 0.42;
    const camY = snapshot.y * 0.42 + 4.1;
    const camZ = sceneZ + 13.5;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(snapshot.x * 0.28, snapshot.y * 0.28 - 0.2, sceneZ - 28);

    this.renderer.render(this.scene, this.camera);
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

    const gl = this.renderer.getContext();
    this.renderer.dispose();
    gl.getExtension('WEBGL_lose_context')?.loseContext();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  private handleResize(): void {
    if (this.disposed) {
      return;
    }
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const aspect = width / height;

    // Keep full 3x3 grid comfortably inside narrow portrait phone screens and wide desktops
    const targetHalfWidthTan = 0.43;
    const adaptiveFovRad = 2 * Math.atan(targetHalfWidthTan / Math.max(0.38, aspect));
    const adaptiveFovDeg = THREE.MathUtils.clamp(
      THREE.MathUtils.radToDeg(adaptiveFovRad),
      52,
      84,
    );

    this.camera.fov = adaptiveFovDeg;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private buildPrimitivePlane(): {
    root: THREE.Group;
    visual: THREE.Group;
    thruster: THREE.Mesh;
    thrusterMat: THREE.MeshBasicMaterial;
    shieldBubble: THREE.Mesh;
    magnetRing: THREE.Mesh;
    fastTravelRing: THREE.Mesh;
  } {
    const root = new THREE.Group();
    const visual = new THREE.Group();
    // Nose built facing +Z (matches Osoba 2 .glb spec); visual rotated Math.PI around Y to fly toward -Z
    visual.rotation.y = Math.PI;

    const bodyGeom = new THREE.ConeGeometry(0.36, 2.2, 6);
    bodyGeom.rotateX(Math.PI / 2); // Tip points toward +Z
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.3,
      metalness: 0.35,
    });
    const body = new THREE.Mesh(bodyGeom, bodyMat);
    visual.add(body);

    const wingGeom = new THREE.BoxGeometry(2.1, 0.08, 0.72);
    const wingMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(this.theme.gradient[this.theme.gradient.length - 1] ?? '#21d789'),
      emissive: new THREE.Color(this.theme.gradient[this.theme.gradient.length - 1] ?? '#21d789'),
      emissiveIntensity: 0.25,
      roughness: 0.35,
      metalness: 0.3,
    });
    const wings = new THREE.Mesh(wingGeom, wingMat);
    wings.position.set(0, -0.02, -0.2);
    visual.add(wings);

    const tailGeom = new THREE.BoxGeometry(0.08, 0.55, 0.48);
    const tail = new THREE.Mesh(tailGeom, wingMat);
    tail.position.set(0, 0.28, -0.85);
    visual.add(tail);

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
    visual.add(cockpit);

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

    // Copilot coin-magnet golden aura ring
    const magnetGeom = new THREE.TorusGeometry(1.45, 0.06, 6, 24);
    const magnetMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.65,
    });
    const magnetRing = new THREE.Mesh(magnetGeom, magnetMat);
    magnetRing.visible = false;
    root.add(magnetRing);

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
      fastGeom,
    );
    this.disposableMats.push(
      bodyMat,
      wingMat,
      cockpitMat,
      thrusterMat,
      shieldMat,
      magnetMat,
      fastMat,
    );

    root.add(visual);
    return { root, visual, thruster, thrusterMat, shieldBubble, magnetRing, fastTravelRing };
  }

  private buildGhostPlane(ghost: Ghost): { root: THREE.Group; visual: THREE.Group } {
    const root = new THREE.Group();
    const visual = new THREE.Group();
    visual.rotation.y = Math.PI;

    // ~40% opacity translucent ghost material
    const ghostMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      roughness: 0.25,
      metalness: 0.2,
    });

    const bodyGeom = new THREE.ConeGeometry(0.36, 2.2, 6);
    bodyGeom.rotateX(Math.PI / 2);
    const body = new THREE.Mesh(bodyGeom, ghostMat);
    visual.add(body);

    const wingGeom = new THREE.BoxGeometry(2.1, 0.08, 0.72);
    const wings = new THREE.Mesh(wingGeom, ghostMat);
    wings.position.set(0, -0.02, -0.2);
    visual.add(wings);

    const tailGeom = new THREE.BoxGeometry(0.08, 0.55, 0.48);
    const tail = new THREE.Mesh(tailGeom, ghostMat);
    tail.position.set(0, 0.28, -0.85);
    visual.add(tail);

    // Floating nickname + agent label sprite above ghost airplane
    const labelTex = createGhostLabelTexture(ghost.nickname, ghost.agent);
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
    return { root, visual };
  }

  private buildGuideRails(): THREE.Group {
    const group = new THREE.Group();
    const halfGrid = CELL_SIZE * 1.5; // 4.5
    const railLength = VISIBLE_AHEAD + 20;

    // 4 outer corners + inner 3x3 divider rails running into depth
    const positions: number[] = [];
    const coords = [-halfGrid, -CELL_SIZE * 0.5, CELL_SIZE * 0.5, halfGrid];
    for (const x of coords) {
      for (const y of coords) {
        const isOuter = Math.abs(x) === halfGrid || Math.abs(y) === halfGrid;
        if (!isOuter) {
          continue;
        }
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
    const half = CELL_SIZE * 1.5; // 4.5
    const div = CELL_SIZE * 0.5;  // 1.5

    // Full 3x3 grid frame in XY plane at z = 0
    const pts = [
      // Vertical lines (4)
      -half, -half, 0, -half, half, 0,
      -div, -half, 0, -div, half, 0,
      div, -half, 0, div, half, 0,
      half, -half, 0, half, half, 0,
      // Horizontal lines (4)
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
      opacity: 0.55,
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

  private preallocatePool(
    pool: THREE.Mesh[],
    geom: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geom, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      pool.push(mesh);
    }
  }

  private borrowFromPool(
    pool: THREE.Mesh[],
    index: number,
    geom: THREE.BufferGeometry,
    mat: THREE.Material,
  ): THREE.Mesh {
    if (index < pool.length) {
      return pool[index];
    }
    const mesh = new THREE.Mesh(geom, mat);
    this.scene.add(mesh);
    pool.push(mesh);
    return mesh;
  }

  private updateVisibleObjects(planeSimZ: number, timeMs: number): void {
    const objects = this.track.objects;
    const minZ = planeSimZ - VISIBLE_BEHIND;
    const maxZ = planeSimZ + VISIBLE_AHEAD;

    // Advance sliding window start (objects are sorted by z)
    while (this.windowStartIdx < objects.length && objects[this.windowStartIdx].z < minZ) {
      this.windowStartIdx += 1;
    }

    let usedCoins = 0;
    let usedObstacles = 0;
    let usedBoosts = 0;
    const spinRad = timeMs * 0.003;

    for (let i = this.windowStartIdx; i < objects.length; i++) {
      const obj: TrackObject = objects[i];
      if (obj.z > maxZ) {
        break;
      }

      const ox = cellToWorld(obj.col);
      const oy = cellToWorld(obj.level);
      const oz = simToSceneZ(obj.z);

      if (obj.type === 'coin') {
        if (this.collectedCoins.has(obj.id)) {
          continue;
        }
        const mesh = this.borrowFromPool(this.coinPool, usedCoins++, this.coinGeom, this.coinMat);
        mesh.visible = true;
        mesh.position.set(ox, oy, oz);
        mesh.rotation.set(0.3, spinRad + i * 0.5, 0);
      } else if (obj.type === 'obstacle') {
        const mesh = this.borrowFromPool(
          this.obstaclePool,
          usedObstacles++,
          this.obstacleGeom,
          this.obstacleMat,
        );
        mesh.visible = true;
        mesh.position.set(ox, oy, oz);
        mesh.rotation.set(spinRad * 0.35 + i, spinRad * 0.45, 0);
      } else if (obj.type === 'boost') {
        const mesh = this.borrowFromPool(
          this.boostPool,
          usedBoosts++,
          this.boostGeom,
          this.boostMat,
        );
        mesh.visible = true;
        mesh.position.set(ox, oy, oz);
        mesh.rotation.set(0, 0, spinRad * 1.1);
      }
    }

    // Hide unused pooled meshes
    for (let i = usedCoins; i < this.coinPool.length; i++) {
      this.coinPool[i].visible = false;
    }
    for (let i = usedObstacles; i < this.obstaclePool.length; i++) {
      this.obstaclePool[i].visible = false;
    }
    for (let i = usedBoosts; i < this.boostPool.length; i++) {
      this.boostPool[i].visible = false;
    }
  }
}
