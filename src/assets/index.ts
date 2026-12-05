import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DEFAULT_PLANE_ID } from '../../shared/constants';
import type { AgentId, AgentInfo, PlaneId } from '../../shared/types';
import { createDoubleTokenModel, createIdeTokenMesh, type IdeTokenId } from './ideTokens';
import { getPlaneAssetUrl } from './planeCatalog';

export * from './ideTokens';
export * from './planeCatalog';

export type ModelName =
  | 'plane'
  | 'coin'
  | 'obstacle'
  | 'boost'
  | 'double-token'
  | 'double-score'
  | 'magnet'
  | 'repair-kit';

interface GlbNormalizeOptions {
  targetSize: number;
  preRotate?: { x?: number; y?: number; z?: number };
  emissiveTint?: number;
  emissiveIntensity?: number;
  maxRoughness?: number;
  minMetalness?: number;
}

const GLB_PICKUP_SPECS: Partial<Record<ModelName, { url: string; opts: GlbNormalizeOptions }>> = {
  // First Aid Kit by Quaternius (https://poly.pizza/m/wP00rePSRD)
  'repair-kit': {
    url: '/assets/repair_kit.glb',
    opts: {
      targetSize: 1.6,
      emissiveTint: 0x22c55e,
      emissiveIntensity: 0.12,
    },
  },
  // Magnet by Poly by Google (https://poly.pizza/m/7dHLjQ8eZhu)
  magnet: {
    url: '/assets/magnet.glb',
    opts: {
      targetSize: 1.6,
      preRotate: { x: Math.PI / 2 },
      emissiveTint: 0xe879f9,
      emissiveIntensity: 0.14,
      maxRoughness: 0.45,
      minMetalness: 0.25,
    },
  },
};

const glbTemplateCache = new Map<string, Promise<THREE.Object3D | null>>();
let sharedGltfLoader: GLTFLoader | null = null;

function isTestDomEnvironment(): boolean {
  if (typeof window === 'undefined') return true;
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

function loadNormalizedGlb(url: string, opts: GlbNormalizeOptions): Promise<THREE.Object3D | null> {
  if (isTestDomEnvironment()) {
    return Promise.resolve(null);
  }
  const cached = glbTemplateCache.get(url);
  if (cached) {
    return cached.then((tpl) => (tpl ? tpl.clone(true) : null));
  }

  sharedGltfLoader ??= new GLTFLoader();
  const promise = sharedGltfLoader
    .loadAsync(url)
    .then((gltf) => {
      const inner = gltf.scene;
      if (opts.preRotate) {
        inner.rotation.set(
          opts.preRotate.x ?? 0,
          opts.preRotate.y ?? 0,
          opts.preRotate.z ?? 0,
        );
      }
      inner.updateMatrixWorld(true);

      // Compute bounds after orientation and normalize to centered targetSize
      const rawBox = new THREE.Box3().setFromObject(inner);
      const rawSize = new THREE.Vector3();
      const rawCenter = new THREE.Vector3();
      rawBox.getSize(rawSize);
      rawBox.getCenter(rawCenter);
      const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
      const scale = maxDim > 1e-6 ? opts.targetSize / maxDim : 1;

      const wrapper = new THREE.Group();
      wrapper.name = `glb_${url}`;
      const pivot = new THREE.Group();
      pivot.add(inner);
      inner.position.set(-rawCenter.x, -rawCenter.y, -rawCenter.z);
      pivot.scale.setScalar(scale);
      wrapper.add(pivot);

      // Ensure crisp visibility inside the dark IDE tunnel
      wrapper.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial) {
            if (opts.maxRoughness !== undefined) {
              mat.roughness = Math.min(mat.roughness, opts.maxRoughness);
            }
            if (opts.minMetalness !== undefined) {
              mat.metalness = Math.max(mat.metalness, opts.minMetalness);
            }
            if (opts.emissiveTint !== undefined && opts.emissiveIntensity !== undefined) {
              mat.emissive = new THREE.Color(opts.emissiveTint);
              mat.emissiveIntensity = opts.emissiveIntensity;
            }
          }
        }
      });

      wrapper.updateMatrixWorld(true);
      return wrapper as THREE.Object3D;
    })
    .catch((err) => {
      console.warn(`[assets] Failed to load ${url}, using fallback mesh:`, err);
      return null;
    });

  glbTemplateCache.set(url, promise);
  return promise.then((tpl) => (tpl ? tpl.clone(true) : null));
}

const planeModelCache = new Map<PlaneId, Promise<THREE.Object3D | null>>();

function normalizePlane(model: THREE.Object3D): THREE.Object3D {
  const bounds = new THREE.Box3().setFromObject(model);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const span = Math.max(size.x, size.z);
  if (span > 0) {
    const scale = 2.6 / span;
    model.scale.setScalar(scale);
    model.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
  }
  return model;
}

function loadPlane(planeId: PlaneId): Promise<THREE.Object3D | null> {
  let template = planeModelCache.get(planeId);
  if (!template) {
    sharedGltfLoader ??= new GLTFLoader();
    template = sharedGltfLoader
      .loadAsync(getPlaneAssetUrl(planeId))
      .then((gltf) => normalizePlane(gltf.scene))
      .catch((err) => {
        planeModelCache.delete(planeId);
        console.warn(`[assets] Failed to load plane ${planeId}, using fallback mesh:`, err);
        return null;
      });
    planeModelCache.set(planeId, template);
  }
  return template.then((model) => model?.clone(true) ?? null);
}

export function loadModel(
  name: ModelName,
  tokenId: IdeTokenId = 'ij',
  planeId: PlaneId = DEFAULT_PLANE_ID,
): Promise<THREE.Object3D | null> {
  if (name === 'coin') {
    return Promise.resolve(createIdeTokenMesh(tokenId));
  }
  if (name === 'double-token' || name === 'double-score') {
    return Promise.resolve(createDoubleTokenModel({ textureSize: 256 }).group);
  }
  const spec = GLB_PICKUP_SPECS[name];
  if (spec) {
    return loadNormalizedGlb(spec.url, spec.opts);
  }
  if (name === 'plane') {
    return loadPlane(planeId);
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