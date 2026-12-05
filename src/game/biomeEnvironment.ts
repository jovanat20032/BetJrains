import * as THREE from 'three';
import type { Theme } from '../../shared/types';
import { loadBiomePropModel } from '../assets/biomes';
import {
  BIOME_ORDER,
  BIOME_PALETTES,
  generateBiomeProps,
  getBiomeBlend,
  mapTrackZToBiomeZ,
  sampleTerrainHeight,
  type BiomeId,
  type BiomePropKind,
  type BiomePropPlacement,
  type BiomeWeights,
} from './biomes';

const TERRAIN_WIDTH = 220;
const TERRAIN_SEG_X = 24;
const TERRAIN_STEP_Z = 6;
const TERRAIN_SEG_Z = 48; // 288 units deep (-24 behind .. +264 ahead)
const TERRAIN_BEHIND_Z = 24;

const PROP_VISIBLE_BEHIND = 22;
const PROP_VISIBLE_AHEAD = 235;

const ALL_PROP_KINDS: readonly BiomePropKind[] = [
  'forest-tree-1',
  'forest-tree-2',
  'forest-tree-3',
  'forest-tree-4',
  'forest-rock',
  'desert-cactus',
  'desert-pyramid',
  'desert-rock',
  'desert-mesa',
  'mountain-peak',
  'mountain-rock',
  'city-building-1',
  'city-building-2',
  'city-skyscraper-1',
  'city-skyscraper-2',
  'sky-cloud',
];

const POOL_CAPACITY: Record<BiomePropKind, number> = {
  'forest-tree-1': 56,
  'forest-tree-2': 56,
  'forest-tree-3': 48,
  'forest-tree-4': 44,
  'forest-rock': 16,
  'desert-cactus': 24,
  'desert-pyramid': 12,
  'desert-rock': 16,
  'desert-mesa': 16,
  'mountain-peak': 26,
  'mountain-rock': 20,
  'city-building-1': 18,
  'city-building-2': 18,
  'city-skyscraper-1': 18,
  'city-skyscraper-2': 18,
  'sky-cloud': 14,
};

interface InstancedPropPart {
  mesh: THREE.InstancedMesh;
  localMatrix: THREE.Matrix4;
  isIdentity: boolean;
}

interface InstancedPropBatch {
  capacity: number;
  parts: InstancedPropPart[];
}

interface ParsedPalette {
  skyTop: THREE.Color;
  skyMid: THREE.Color;
  skyHorizon: THREE.Color;
  groundPrimary: THREE.Color;
  groundAccent: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  sunColor: THREE.Color;
  railColor: THREE.Color;
  railOpacity: number;
  sunElevation: number;
  sunAzimuth: number;
}

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uStarAlpha;
uniform float uTime;

varying vec3 vDir;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

void main() {
  vec3 dir = normalize(vDir);
  float h = clamp(dir.y, 0.0, 1.0);

  vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.34, h));
  col = mix(col, uSkyTop, smoothstep(0.30, 0.88, h));

  // Soft sun/sunset halo above the horizon
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
  float halo = pow(sunAmt, 10.0) * 0.28 + pow(sunAmt, 96.0) * 0.65;
  col += uSunColor * halo * smoothstep(-0.04, 0.12, dir.y);

  // Subtle twinkling starfield in the night city phase (1500–2000 m)
  if (uStarAlpha > 0.01 && dir.y > 0.05) {
    vec3 cell = floor(dir * 125.0);
    float rnd = hash31(cell);
    if (rnd > 0.991) {
      float twinkle = 0.55 + 0.45 * sin(uTime * 2.4 + rnd * 628.0);
      float elevFade = smoothstep(0.05, 0.28, dir.y);
      col += vec3(0.85, 0.92, 1.0) * uStarAlpha * elevFade * twinkle * 0.95;
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

function createCityWindowTexture(accentHex: string, secondaryHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0d1322';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cols = 6;
    const rows = 18;
    const padX = 6;
    const padY = 6;
    const cellW = (canvas.width - padX * 2) / cols;
    const cellH = (canvas.height - padY * 2) / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const hash = ((r * 37 + c * 17 + r * c * 7) % 100) / 100;
        if (hash < 0.34) {
          ctx.fillStyle = '#141c30';
        } else if (hash < 0.66) {
          ctx.fillStyle = '#fef3c7';
        } else if (hash < 0.84) {
          ctx.fillStyle = '#bae6fd';
        } else if (hash < 0.93) {
          ctx.fillStyle = accentHex;
        } else {
          ctx.fillStyle = secondaryHex;
        }
        ctx.fillRect(
          padX + c * cellW + 2,
          padY + r * cellH + 2,
          Math.max(2, cellW - 5),
          Math.max(2, cellH - 5),
        );
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export interface BiomeSceneTargets {
  scene: THREE.Scene;
  fog: THREE.Fog;
  hemiLight: THREE.HemisphereLight;
  dirLight: THREE.DirectionalLight;
  railMat: THREE.LineBasicMaterial;
  ringMat: THREE.LineBasicMaterial;
}

export class BiomeEnvironment {
  private readonly targets: BiomeSceneTargets;
  private readonly trackLengthZ: number;
  private readonly themeAccentColor: THREE.Color;
  private readonly themeSecondaryColor: THREE.Color;

  private readonly palettes: Record<BiomeId, ParsedPalette>;

  // Dynamic sky dome
  private readonly skyMesh: THREE.Mesh;
  private readonly skyUniforms: {
    uSkyTop: { value: THREE.Color };
    uSkyMid: { value: THREE.Color };
    uSkyHorizon: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uStarAlpha: { value: number };
    uTime: { value: number };
  };
  private readonly bgColor = new THREE.Color();

  // Seamless vertex-colored continuous terrain ribbon
  private readonly terrainMesh: THREE.Mesh;
  private readonly terrainPosAttr: THREE.BufferAttribute;
  private readonly terrainColorAttr: THREE.BufferAttribute;
  private lastTerrainAnchorZ = Number.NaN;

  // Deterministic scenery props + GPU-instanced sliding-window batches
  private readonly placements: BiomePropPlacement[];
  private readonly propPosY: Float32Array;
  private readonly propSinHalfY: Float32Array;
  private readonly propCosHalfY: Float32Array;
  private propWindowIdx = 0;
  private lastSimZ = 0;
  private readonly propBatches: Record<BiomePropKind, InstancedPropBatch>;
  private readonly usedCounts: Record<BiomePropKind, number>;

  // Scratch math objects to avoid per-frame allocations
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpPropMatrix = new THREE.Matrix4();
  private readonly tmpPartMatrix = new THREE.Matrix4();
  private readonly tmpSkyTop = new THREE.Color();
  private readonly tmpSkyMid = new THREE.Color();
  private readonly tmpSkyHorizon = new THREE.Color();
  private readonly tmpHemiSky = new THREE.Color();
  private readonly tmpHemiGround = new THREE.Color();
  private readonly tmpSunColor = new THREE.Color();
  private readonly tmpRailColor = new THREE.Color();
  private readonly tmpGroundA = new THREE.Color();
  private readonly tmpGroundB = new THREE.Color();
  private readonly tmpVertexColor = new THREE.Color();
  private readonly snowColor = new THREE.Color('#e6eef8');

  private readonly disposableGeoms: THREE.BufferGeometry[] = [];
  private readonly disposableMats: THREE.Material[] = [];
  private readonly disposableTextures: THREE.Texture[] = [];
  private disposed = false;

  constructor(targets: BiomeSceneTargets, trackLengthZ: number, theme: Theme) {
    this.targets = targets;
    this.trackLengthZ = Math.max(200, trackLengthZ);
    this.themeAccentColor = new THREE.Color(theme.gradient[0] ?? theme.accent);
    this.themeSecondaryColor = new THREE.Color(theme.gradient[1] ?? theme.accent);

    this.palettes = this.buildParsedPalettes();

    // 1. Sky dome (3-stop gradient + sun halo + night stars)
    this.skyUniforms = {
      uSkyTop: { value: this.palettes.forest.skyTop.clone() },
      uSkyMid: { value: this.palettes.forest.skyMid.clone() },
      uSkyHorizon: { value: this.palettes.forest.skyHorizon.clone() },
      uSunColor: { value: this.palettes.forest.sunColor.clone() },
      uSunDir: { value: new THREE.Vector3(0.3, 0.65, -0.7).normalize() },
      uStarAlpha: { value: 0 },
      uTime: { value: 0 },
    };

    const skyGeom = new THREE.SphereGeometry(280, 20, 14);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeom, skyMat);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -100;
    this.targets.scene.add(this.skyMesh);
    this.targets.scene.background = this.bgColor;
    this.disposableGeoms.push(skyGeom);
    this.disposableMats.push(skyMat);

    // 2. Seamless continuous terrain ribbon
    const terrain = this.buildTerrainRibbon();
    this.terrainMesh = terrain.mesh;
    this.terrainPosAttr = terrain.posAttr;
    this.terrainColorAttr = terrain.colorAttr;
    this.targets.scene.add(this.terrainMesh);

    // 3. Modular scenery props: precompute static heights & Y-rotations once, render via InstancedMesh
    this.placements = generateBiomeProps(this.trackLengthZ);
    this.propPosY = new Float32Array(this.placements.length);
    this.propSinHalfY = new Float32Array(this.placements.length);
    this.propCosHalfY = new Float32Array(this.placements.length);
    for (let i = 0; i < this.placements.length; i++) {
      const p = this.placements[i];
      const halfY = p.rotY * 0.5;
      this.propSinHalfY[i] = Math.sin(halfY);
      this.propCosHalfY[i] = Math.cos(halfY);
      if (p.floatingY !== undefined) {
        this.propPosY[i] = p.floatingY;
      } else {
        const biomeZ = mapTrackZToBiomeZ(p.z, this.trackLengthZ);
        const weights = getBiomeBlend(biomeZ);
        const groundY = sampleTerrainHeight(p.x, biomeZ, weights);
        if (p.kind === 'mountain-peak') {
          // Wide Quaternius mountain ridge sits over a steep canyon wall:
          // anchor to the lower inner slope and embed deeper so it overlaps cleanly with the terrain snow
          const innerX = Math.sign(p.x) * Math.max(14, Math.abs(p.x) - 18);
          const innerGroundY = sampleTerrainHeight(innerX, biomeZ, weights);
          this.propPosY[i] = Math.min(groundY, innerGroundY) - 4.2;
        } else if (p.kind === 'mountain-rock') {
          this.propPosY[i] = groundY - 1.2;
        } else if (p.biome === 'forest') {
          this.propPosY[i] = groundY - 0.85;
        } else {
          this.propPosY[i] = groundY - 0.55;
        }
      }
    }

    const proceduralTemplates = this.buildProceduralPropTemplates(theme);
    this.propBatches = {} as Record<BiomePropKind, InstancedPropBatch>;
    this.usedCounts = {} as Record<BiomePropKind, number>;

    for (const kind of ALL_PROP_KINDS) {
      this.propBatches[kind] = this.createInstancedBatch(proceduralTemplates[kind], POOL_CAPACITY[kind]);
      this.usedCounts[kind] = 0;
    }

    this.loadDropInBiomeModels();
    this.update(0, new THREE.Vector3(0, 4, 13.5), 0);
  }

  update(simZ: number, cameraPosition: THREE.Vector3, timeSec: number): void {
    if (this.disposed) {
      return;
    }
    this.lastSimZ = simZ;

    const biomeZ = mapTrackZToBiomeZ(simZ, this.trackLengthZ);
    const weights = getBiomeBlend(biomeZ);

    // 1. Smoothly blend sky, fog, lights, and rail colors using THREE.Color.lerpColors
    this.blendPaletteColor(weights, 'skyTop', this.tmpSkyTop);
    this.blendPaletteColor(weights, 'skyMid', this.tmpSkyMid);
    this.blendPaletteColor(weights, 'skyHorizon', this.tmpSkyHorizon);
    this.blendPaletteColor(weights, 'hemiSky', this.tmpHemiSky);
    this.blendPaletteColor(weights, 'hemiGround', this.tmpHemiGround);
    this.blendPaletteColor(weights, 'sunColor', this.tmpSunColor);
    this.blendPaletteColor(weights, 'railColor', this.tmpRailColor);

    this.skyUniforms.uSkyTop.value.copy(this.tmpSkyTop);
    this.skyUniforms.uSkyMid.value.copy(this.tmpSkyMid);
    this.skyUniforms.uSkyHorizon.value.copy(this.tmpSkyHorizon);
    this.skyUniforms.uSunColor.value.copy(this.tmpSunColor);
    this.skyUniforms.uStarAlpha.value = weights.city;
    this.skyUniforms.uTime.value = timeSec;

    const sunElev =
      this.palettes.forest.sunElevation * weights.forest +
      this.palettes.desert.sunElevation * weights.desert +
      this.palettes.mountains.sunElevation * weights.mountains +
      this.palettes.city.sunElevation * weights.city;
    const sunAz =
      this.palettes.forest.sunAzimuth * weights.forest +
      this.palettes.desert.sunAzimuth * weights.desert +
      this.palettes.mountains.sunAzimuth * weights.mountains +
      this.palettes.city.sunAzimuth * weights.city;

    const cosElev = Math.cos(sunElev);
    this.skyUniforms.uSunDir.value
      .set(Math.sin(sunAz) * cosElev, Math.sin(sunElev), -Math.cos(sunAz) * cosElev)
      .normalize();

    this.skyMesh.position.copy(cameraPosition);

    // Critical invisible-horizon invariant: fog color always equals skyHorizon!
    this.targets.fog.color.copy(this.tmpSkyHorizon);
    this.bgColor.copy(this.tmpSkyHorizon);

    // Lights smoothly adapt across day -> golden noon -> red sunset -> neon night
    this.targets.hemiLight.color.copy(this.tmpHemiSky);
    this.targets.hemiLight.groundColor.copy(this.tmpHemiGround);
    this.targets.hemiLight.intensity = 1.25 - weights.city * 0.25;

    this.targets.dirLight.color.copy(this.tmpSunColor);
    this.targets.dirLight.intensity = 1.05 - weights.city * 0.3;
    this.targets.dirLight.position.set(
      this.skyUniforms.uSunDir.value.x * 26,
      Math.max(6, this.skyUniforms.uSunDir.value.y * 28),
      -simZ + 12 + this.skyUniforms.uSunDir.value.z * 14,
    );

    const railOpacity =
      this.palettes.forest.railOpacity * weights.forest +
      this.palettes.desert.railOpacity * weights.desert +
      this.palettes.mountains.railOpacity * weights.mountains +
      this.palettes.city.railOpacity * weights.city;

    this.targets.railMat.color.copy(this.tmpRailColor);
    this.targets.railMat.opacity = railOpacity * 0.78;
    this.targets.ringMat.color.copy(this.tmpRailColor);
    this.targets.ringMat.opacity = railOpacity;

    // 2. Scroll continuous terrain ribbon in discrete 6 m Z-steps (zero seam, GPU flatShading)
    const anchorZ = Math.floor(simZ / TERRAIN_STEP_Z) * TERRAIN_STEP_Z;
    if (anchorZ !== this.lastTerrainAnchorZ) {
      this.lastTerrainAnchorZ = anchorZ;
      this.rebuildTerrainVertices(anchorZ);
    }

    // 3. Update GPU-instanced sliding-window scenery props
    this.updateVisibleProps(simZ);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.targets.scene.remove(this.skyMesh);
    this.targets.scene.remove(this.terrainMesh);

    for (const kind of ALL_PROP_KINDS) {
      this.disposeBatch(this.propBatches[kind]);
    }

    for (const geom of this.disposableGeoms) {
      geom.dispose();
    }
    for (const mat of this.disposableMats) {
      mat.dispose();
    }
    for (const tex of this.disposableTextures) {
      tex.dispose();
    }
  }

  private buildParsedPalettes(): Record<BiomeId, ParsedPalette> {
    const out = {} as Record<BiomeId, ParsedPalette>;
    for (const id of BIOME_ORDER) {
      const p = BIOME_PALETTES[id];
      const skyHorizon = new THREE.Color(p.skyHorizon);
      // In the City night phase, infuse a subtle JetBrains IDE theme glow along the horizon
      if (id === 'city') {
        skyHorizon.lerp(this.themeAccentColor, 0.2);
      }
      out[id] = {
        skyTop: new THREE.Color(p.skyTop),
        skyMid: new THREE.Color(p.skyMid),
        skyHorizon,
        groundPrimary: new THREE.Color(p.groundPrimary),
        groundAccent: new THREE.Color(p.groundAccent),
        hemiSky: new THREE.Color(p.hemiSky),
        hemiGround: new THREE.Color(p.hemiGround),
        sunColor: new THREE.Color(p.sunColor),
        railColor:
          id === 'city'
            ? new THREE.Color(p.railColor).lerp(this.themeSecondaryColor, 0.35)
            : new THREE.Color(p.railColor),
        railOpacity: p.railOpacity,
        sunElevation: p.sunElevation,
        sunAzimuth: p.sunAzimuth,
      };
    }
    return out;
  }

  private blendPaletteColor(
    weights: BiomeWeights,
    field:
      | 'skyTop'
      | 'skyMid'
      | 'skyHorizon'
      | 'groundPrimary'
      | 'groundAccent'
      | 'hemiSky'
      | 'hemiGround'
      | 'sunColor'
      | 'railColor',
    out: THREE.Color,
  ): void {
    // Pairwise lerpColors across consecutive phases so every transition uses THREE.Color.lerpColors
    if (weights.forest > 0 && weights.desert > 0) {
      out.lerpColors(this.palettes.forest[field], this.palettes.desert[field], weights.desert);
    } else if (weights.desert > 0 && weights.mountains > 0) {
      out.lerpColors(
        this.palettes.desert[field],
        this.palettes.mountains[field],
        weights.mountains,
      );
    } else if (weights.mountains > 0 && weights.city > 0) {
      out.lerpColors(this.palettes.mountains[field], this.palettes.city[field], weights.city);
    } else if (weights.forest >= 0.999) {
      out.copy(this.palettes.forest[field]);
    } else if (weights.desert >= 0.999) {
      out.copy(this.palettes.desert[field]);
    } else if (weights.mountains >= 0.999) {
      out.copy(this.palettes.mountains[field]);
    } else {
      out.copy(this.palettes.city[field]);
    }
  }

  private buildTerrainRibbon(): {
    mesh: THREE.Mesh;
    geom: THREE.BufferGeometry;
    posAttr: THREE.BufferAttribute;
    colorAttr: THREE.BufferAttribute;
  } {
    const cols = TERRAIN_SEG_X + 1;
    const rows = TERRAIN_SEG_Z + 1;
    const vertCount = cols * rows;

    const positions = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    for (let i = 1; i < normals.length; i += 3) {
      normals[i] = 1;
    }
    const indices: number[] = [];

    for (let r = 0; r < TERRAIN_SEG_Z; r++) {
      for (let c = 0; c < TERRAIN_SEG_X; c++) {
        const a = r * cols + c;
        const b = a + 1;
        const d = (r + 1) * cols + c;
        const e = d + 1;
        // Front-facing upward (+Y normal) with +X right and -Z forward
        indices.push(a, b, d, b, e, d);
      }
    }

    const geom = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const colorAttr = new THREE.BufferAttribute(colors, 3);
    colorAttr.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('position', posAttr);
    geom.setAttribute('color', colorAttr);
    geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geom.setIndex(indices);

    // Lightweight Lambert + GPU flatShading (dFdx/dFdy) — zero CPU computeVertexNormals() needed!
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: true,
    });

    const mesh = new THREE.Mesh(geom, mat);
    mesh.frustumCulled = false;

    this.disposableGeoms.push(geom);
    this.disposableMats.push(mat);
    return { mesh, geom, posAttr, colorAttr };
  }

  private rebuildTerrainVertices(anchorZ: number): void {
    const cols = TERRAIN_SEG_X + 1;
    const rows = TERRAIN_SEG_Z + 1;
    const pos = this.terrainPosAttr.array as Float32Array;
    const colArr = this.terrainColorAttr.array as Float32Array;

    for (let r = 0; r < rows; r++) {
      const worldSimZ = anchorZ - TERRAIN_BEHIND_Z + r * TERRAIN_STEP_Z;
      const sceneZ = -worldSimZ;
      const biomeZ = mapTrackZToBiomeZ(worldSimZ, this.trackLengthZ);
      const weights = getBiomeBlend(biomeZ);

      this.blendPaletteColor(weights, 'groundPrimary', this.tmpGroundA);
      this.blendPaletteColor(weights, 'groundAccent', this.tmpGroundB);

      for (let c = 0; c < cols; c++) {
        const u = c / TERRAIN_SEG_X;
        const x = (u - 0.5) * TERRAIN_WIDTH;
        const y = sampleTerrainHeight(x, biomeZ, weights);

        const idx = (r * cols + c) * 3;
        pos[idx] = x;
        pos[idx + 1] = y;
        pos[idx + 2] = sceneZ;

        // Subtle organic variation between groundPrimary & groundAccent
        const patch = 0.5 + 0.5 * Math.sin(x * 0.14 + worldSimZ * 0.06);
        this.tmpVertexColor.lerpColors(this.tmpGroundA, this.tmpGroundB, patch * 0.65);

        // Snow-capped ridges in the Mountains phase
        if (weights.mountains > 0.05 && y > 4.0) {
          const snowMix = Math.min(1, ((y - 4.0) / 14.0) * weights.mountains);
          this.tmpVertexColor.lerp(this.snowColor, snowMix * 0.85);
        }

        // Subtle IDE-themed neon avenue strips flanking the flight corridor in the City phase
        if (weights.city > 0.08) {
          const absX = Math.abs(x);
          if (absX > 5.5 && absX < 12.5) {
            const stripe = 0.5 + 0.5 * Math.sin(worldSimZ * 0.25);
            this.tmpVertexColor.lerp(this.themeAccentColor, weights.city * (0.28 + stripe * 0.22));
          } else if (absX < 5.5) {
            // Darker asphalt directly beneath the flight lane
            this.tmpVertexColor.multiplyScalar(1 - weights.city * 0.35);
          }
        }

        colArr[idx] = this.tmpVertexColor.r;
        colArr[idx + 1] = this.tmpVertexColor.g;
        colArr[idx + 2] = this.tmpVertexColor.b;
      }
    }

    this.terrainPosAttr.needsUpdate = true;
    this.terrainColorAttr.needsUpdate = true;
  }

  private buildProceduralPropTemplates(theme: Theme): Record<BiomePropKind, THREE.Object3D> {
    const accentHex = theme.gradient[0] ?? theme.accent;
    const secondaryHex = theme.gradient[1] ?? theme.accent;

    // Shared lightweight Lambert materials
    const trunkMat = new THREE.MeshLambertMaterial({
      color: 0x5c3d2e,
      flatShading: true,
    });
    const pineDarkMat = new THREE.MeshLambertMaterial({
      color: 0x1b5e35,
      flatShading: true,
    });
    const pineLightMat = new THREE.MeshLambertMaterial({
      color: 0x2f8543,
      flatShading: true,
    });
    const forestRockMat = new THREE.MeshLambertMaterial({
      color: 0x6b7280,
      flatShading: true,
    });
    const cactusMat = new THREE.MeshLambertMaterial({
      color: 0x2d7a47,
      flatShading: true,
    });
    const desertRockMat = new THREE.MeshLambertMaterial({
      color: 0xc27b43,
      flatShading: true,
    });
    const desertMesaMat = new THREE.MeshLambertMaterial({
      color: 0xb66035,
      flatShading: true,
    });
    const mountainStoneMat = new THREE.MeshLambertMaterial({
      color: 0x4b4a59,
      flatShading: true,
    });
    const mountainSnowMat = new THREE.MeshLambertMaterial({
      color: 0xeaf2fb,
      flatShading: true,
    });

    const windowTex = createCityWindowTexture(accentHex, secondaryHex);
    const buildingBodyMat = new THREE.MeshLambertMaterial({
      color: 0x182136,
      map: windowTex,
      emissive: 0xffffff,
      emissiveMap: windowTex,
      emissiveIntensity: 0.72,
    });
    const neonTrimMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(accentHex),
    });
    const neonTrimSecondaryMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(secondaryHex),
    });

    this.disposableTextures.push(windowTex);
    this.disposableMats.push(
      trunkMat,
      pineDarkMat,
      pineLightMat,
      forestRockMat,
      cactusMat,
      desertRockMat,
      desertMesaMat,
      mountainStoneMat,
      mountainSnowMat,
      buildingBodyMat,
      neonTrimMat,
      neonTrimSecondaryMat,
    );

    // 1. Forest Pine Tree (3-tier low-poly spruce)
    const pineGroup = new THREE.Group();
    const pineTrunkG = new THREE.CylinderGeometry(0.32, 0.48, 2.8, 5);
    const pineTier1G = new THREE.ConeGeometry(2.5, 4.4, 6);
    const pineTier2G = new THREE.ConeGeometry(1.95, 3.8, 6);
    const pineTier3G = new THREE.ConeGeometry(1.3, 3.1, 6);
    const pineTrunk = new THREE.Mesh(pineTrunkG, trunkMat);
    pineTrunk.position.y = 1.4;
    const pineT1 = new THREE.Mesh(pineTier1G, pineDarkMat);
    pineT1.position.y = 4.2;
    const pineT2 = new THREE.Mesh(pineTier2G, pineLightMat);
    pineT2.position.y = 6.7;
    const pineT3 = new THREE.Mesh(pineTier3G, pineLightMat);
    pineT3.position.y = 9.0;
    pineGroup.add(pineTrunk, pineT1, pineT2, pineT3);

    // 2. Forest Broadleaf Tree
    const oakGroup = new THREE.Group();
    const oakTrunkG = new THREE.CylinderGeometry(0.35, 0.55, 3.6, 5);
    const oakCrown1G = new THREE.DodecahedronGeometry(2.5, 0);
    const oakCrown2G = new THREE.DodecahedronGeometry(1.85, 0);
    const oakTrunk = new THREE.Mesh(oakTrunkG, trunkMat);
    oakTrunk.position.y = 1.8;
    const oakC1 = new THREE.Mesh(oakCrown1G, pineLightMat);
    oakC1.position.set(0, 5.4, 0);
    const oakC2 = new THREE.Mesh(oakCrown2G, pineDarkMat);
    oakC2.position.set(1.2, 6.4, 0.5);
    oakGroup.add(oakTrunk, oakC1, oakC2);

    // 3. Forest Rock
    const forestRockGroup = new THREE.Group();
    const rockGeom = new THREE.DodecahedronGeometry(2.0, 0);
    const fRock = new THREE.Mesh(rockGeom, forestRockMat);
    fRock.scale.set(1.25, 0.85, 1.05);
    fRock.position.y = 1.2;
    forestRockGroup.add(fRock);

    // 4. Desert Saguaro Cactus
    const cactusGroup = new THREE.Group();
    const cacStemG = new THREE.CylinderGeometry(0.42, 0.48, 5.4, 6);
    const cacArmG = new THREE.CylinderGeometry(0.28, 0.3, 2.0, 6);
    const cacStem = new THREE.Mesh(cacStemG, cactusMat);
    cacStem.position.y = 2.7;
    const cacArmL = new THREE.Mesh(cacArmG, cactusMat);
    cacArmL.position.set(-0.95, 3.3, 0);
    cacArmL.rotation.z = 0.25;
    const cacArmR = new THREE.Mesh(cacArmG, cactusMat);
    cacArmR.position.set(0.95, 2.6, 0);
    cacArmR.rotation.z = -0.28;
    cactusGroup.add(cacStem, cacArmL, cacArmR);

    // 5. Desert Rock
    const desertRockGroup = new THREE.Group();
    const dRock = new THREE.Mesh(rockGeom, desertRockMat);
    dRock.scale.set(1.4, 1.05, 1.15);
    dRock.position.y = 1.5;
    desertRockGroup.add(dRock);

    // 6. Desert Mesa / Canyon Butte
    const mesaGroup = new THREE.Group();
    const mesaBaseG = new THREE.CylinderGeometry(4.2, 7.2, 10.5, 7);
    const mesaTopG = new THREE.CylinderGeometry(3.2, 4.4, 4.5, 7);
    const mesaBase = new THREE.Mesh(mesaBaseG, desertMesaMat);
    mesaBase.position.y = 5.25;
    const mesaTop = new THREE.Mesh(mesaTopG, desertRockMat);
    mesaTop.position.y = 12.2;
    mesaGroup.add(mesaBase, mesaTop);

    // 7. Mountain Alpine Peak (with crisp snow cap)
    const peakGroup = new THREE.Group();
    const peakBaseG = new THREE.ConeGeometry(13.5, 31, 6);
    const peakSnowG = new THREE.ConeGeometry(5.1, 11.4, 6);
    const peakBase = new THREE.Mesh(peakBaseG, mountainStoneMat);
    peakBase.position.y = 15.5;
    const peakSnow = new THREE.Mesh(peakSnowG, mountainSnowMat);
    peakSnow.position.y = 25.4;
    peakGroup.add(peakBase, peakSnow);

    // 8. Mountain Crag Rock
    const mtnRockGroup = new THREE.Group();
    const cragG = new THREE.ConeGeometry(3.4, 7.6, 5);
    const crag = new THREE.Mesh(cragG, mountainStoneMat);
    crag.position.y = 3.8;
    mtnRockGroup.add(crag);

    // 9. City Skyscraper 1 (wide tower + IDE neon crown)
    const city1Group = new THREE.Group();
    const b1G = new THREE.BoxGeometry(7.2, 28, 7.2);
    const b1TrimG = new THREE.BoxGeometry(7.5, 0.55, 7.5);
    const b1 = new THREE.Mesh(b1G, buildingBodyMat);
    b1.position.y = 14;
    const b1Trim = new THREE.Mesh(b1TrimG, neonTrimMat);
    b1Trim.position.y = 28.1;
    city1Group.add(b1, b1Trim);

    // 10. City Skyscraper 2 (tall spire tower + secondary IDE neon trim)
    const city2Group = new THREE.Group();
    const b2G = new THREE.BoxGeometry(6.2, 38, 6.2);
    const b2TrimG = new THREE.BoxGeometry(6.5, 0.55, 6.5);
    const b2SpireG = new THREE.CylinderGeometry(0.18, 0.45, 7.5, 5);
    const b2 = new THREE.Mesh(b2G, buildingBodyMat);
    b2.position.y = 19;
    const b2Trim = new THREE.Mesh(b2TrimG, neonTrimSecondaryMat);
    b2Trim.position.y = 38.1;
    const b2Spire = new THREE.Mesh(b2SpireG, neonTrimMat);
    b2Spire.position.y = 41.8;
    city2Group.add(b2, b2Trim, b2Spire);

    // 11. Desert Pyramid fallback
    const pyramidGroup = new THREE.Group();
    const pyramidG = new THREE.ConeGeometry(12.5, 17.5, 4);
    const pyramidMat = new THREE.MeshLambertMaterial({
      color: 0xd9a760,
      flatShading: true,
    });
    const pyramid = new THREE.Mesh(pyramidG, pyramidMat);
    pyramid.position.y = 8.75;
    pyramid.rotation.y = Math.PI / 4;
    pyramidGroup.add(pyramid);

    // 12. Sky Cloud fallback (fluffy low-poly cluster)
    const cloudGroup = new THREE.Group();
    const cloudMat = new THREE.MeshLambertMaterial({
      color: 0xf8fafc,
      flatShading: true,
    });
    const cloudMainG = new THREE.DodecahedronGeometry(3.2, 0);
    const cloudSideG = new THREE.DodecahedronGeometry(2.3, 0);
    const cMain = new THREE.Mesh(cloudMainG, cloudMat);
    cMain.scale.set(1.5, 0.72, 1.0);
    cMain.position.set(0, 2.2, 0);
    const cLeft = new THREE.Mesh(cloudSideG, cloudMat);
    cLeft.scale.set(1.2, 0.68, 0.95);
    cLeft.position.set(-3.1, 1.8, 0.4);
    const cRight = new THREE.Mesh(cloudSideG, cloudMat);
    cRight.scale.set(1.2, 0.68, 0.95);
    cRight.position.set(3.2, 1.7, -0.3);
    cloudGroup.add(cMain, cLeft, cRight);

    this.disposableMats.push(pyramidMat, cloudMat);
    this.disposableGeoms.push(
      pineTrunkG,
      pineTier1G,
      pineTier2G,
      pineTier3G,
      oakTrunkG,
      oakCrown1G,
      oakCrown2G,
      rockGeom,
      cacStemG,
      cacArmG,
      mesaBaseG,
      mesaTopG,
      peakBaseG,
      peakSnowG,
      cragG,
      b1G,
      b1TrimG,
      b2G,
      b2TrimG,
      b2SpireG,
      pyramidG,
      cloudMainG,
      cloudSideG,
    );

    return {
      'forest-tree-1': pineGroup,
      'forest-tree-2': pineGroup.clone(true),
      'forest-tree-3': oakGroup,
      'forest-tree-4': oakGroup.clone(true),
      'forest-rock': forestRockGroup,
      'desert-cactus': cactusGroup,
      'desert-pyramid': pyramidGroup,
      'desert-rock': desertRockGroup,
      'desert-mesa': mesaGroup,
      'mountain-peak': peakGroup,
      'mountain-rock': mtnRockGroup,
      'city-building-1': city1Group,
      'city-building-2': city1Group.clone(true),
      'city-skyscraper-1': city2Group,
      'city-skyscraper-2': city2Group.clone(true),
      'sky-cloud': cloudGroup,
    };
  }

  private createInstancedBatch(template: THREE.Object3D, capacity: number): InstancedPropBatch {
    template.updateMatrixWorld(true);
    const parts: InstancedPropPart[] = [];

    template.traverse((child) => {
      if (!(child instanceof THREE.Mesh) || !child.geometry || !child.material) {
        return;
      }
      const mesh = new THREE.InstancedMesh(child.geometry, child.material, capacity);
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.targets.scene.add(mesh);

      const localMatrix = child.matrixWorld.clone();
      const el = localMatrix.elements;
      const isIdentity =
        el[0] === 1 &&
        el[1] === 0 &&
        el[2] === 0 &&
        el[3] === 0 &&
        el[4] === 0 &&
        el[5] === 1 &&
        el[6] === 0 &&
        el[7] === 0 &&
        el[8] === 0 &&
        el[9] === 0 &&
        el[10] === 1 &&
        el[11] === 0 &&
        el[12] === 0 &&
        el[13] === 0 &&
        el[14] === 0 &&
        el[15] === 1;

      parts.push({ mesh, localMatrix, isIdentity });
    });

    return { capacity, parts };
  }

  private disposeBatch(batch: InstancedPropBatch): void {
    for (let i = 0; i < batch.parts.length; i++) {
      const mesh = batch.parts[i].mesh;
      this.targets.scene.remove(mesh);
      mesh.dispose();
    }
  }

  private loadDropInBiomeModels(): void {
    for (const kind of ALL_PROP_KINDS) {
      void loadBiomePropModel(kind).then((loaded) => {
        if (!loaded || this.disposed) {
          return;
        }
        const prev = this.propBatches[kind];
        this.propBatches[kind] = this.createInstancedBatch(loaded, prev.capacity);
        this.disposeBatch(prev);
        this.updateVisibleProps(this.lastSimZ);
      });
    }
  }

  private updateVisibleProps(simZ: number): void {
    const minZ = simZ - PROP_VISIBLE_BEHIND;
    const maxZ = simZ + PROP_VISIBLE_AHEAD;

    // Handle rewind/restart if simZ jumps backward
    if (
      this.propWindowIdx > 0 &&
      this.propWindowIdx <= this.placements.length &&
      this.placements[this.propWindowIdx - 1].z >= minZ
    ) {
      this.propWindowIdx = 0;
    }

    while (
      this.propWindowIdx < this.placements.length &&
      this.placements[this.propWindowIdx].z < minZ
    ) {
      this.propWindowIdx += 1;
    }

    for (const kind of ALL_PROP_KINDS) {
      this.usedCounts[kind] = 0;
    }

    for (let i = this.propWindowIdx; i < this.placements.length; i++) {
      const p = this.placements[i];
      if (p.z > maxZ) {
        break;
      }

      const batch = this.propBatches[p.kind];
      const slot = this.usedCounts[p.kind];
      if (slot >= batch.capacity) {
        continue;
      }
      this.usedCounts[p.kind] = slot + 1;

      // Smooth horizon rise-in across the last 22 m inside fog so props never pop
      const distAhead = p.z - simZ;
      const horizonFade =
        distAhead > PROP_VISIBLE_AHEAD - 22
          ? Math.max(0.05, (PROP_VISIBLE_AHEAD - distAhead) / 22)
          : 1;
      const s = p.scale * horizonFade;

      this.tmpPos.set(p.x, this.propPosY[i], -p.z);
      this.tmpQuat.set(0, this.propSinHalfY[i], 0, this.propCosHalfY[i]);
      this.tmpScale.set(s, s, s);
      this.tmpPropMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);

      const parts = batch.parts;
      for (let j = 0; j < parts.length; j++) {
        const part = parts[j];
        if (part.isIdentity) {
          part.mesh.setMatrixAt(slot, this.tmpPropMatrix);
        } else {
          this.tmpPartMatrix.multiplyMatrices(this.tmpPropMatrix, part.localMatrix);
          part.mesh.setMatrixAt(slot, this.tmpPartMatrix);
        }
      }
    }

    for (const kind of ALL_PROP_KINDS) {
      const count = this.usedCounts[kind];
      const parts = this.propBatches[kind].parts;
      for (let j = 0; j < parts.length; j++) {
        const mesh = parts[j].mesh;
        mesh.count = count;
        mesh.visible = count > 0;
        if (count > 0) {
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
  }
}
