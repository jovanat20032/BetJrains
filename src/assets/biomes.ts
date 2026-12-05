import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BiomePropKind } from '../game/biomes';

export interface BiomePropAssetSpec {
  kind: BiomePropKind;
  /** Relative URL served from `public/assets/biomes/<file>`. */
  url: string;
  /** Normalized world height in Three.js units so dropped-in models match scene proportions automatically. */
  targetHeight: number;
}

export const BIOME_PROP_ASSET_SPECS: Record<BiomePropKind, BiomePropAssetSpec> = {
  'forest-tree-1': {
    kind: 'forest-tree-1',
    url: '/assets/biomes/forest-tree-1.glb',
    targetHeight: 11,
  },
  'forest-tree-2': {
    kind: 'forest-tree-2',
    url: '/assets/biomes/forest-tree-2.glb',
    targetHeight: 9.5,
  },
  'forest-rock': {
    kind: 'forest-rock',
    url: '/assets/biomes/forest-rock.glb',
    targetHeight: 3.6,
  },
  'desert-cactus': {
    kind: 'desert-cactus',
    url: '/assets/biomes/desert-cactus.glb',
    targetHeight: 5.5,
  },
  'desert-rock': {
    kind: 'desert-rock',
    url: '/assets/biomes/desert-rock.glb',
    targetHeight: 4.5,
  },
  'desert-mesa': {
    kind: 'desert-mesa',
    url: '/assets/biomes/desert-mesa.glb',
    targetHeight: 16,
  },
  'mountain-peak': {
    kind: 'mountain-peak',
    url: '/assets/biomes/mountain-peak.glb',
    targetHeight: 34,
  },
  'mountain-rock': {
    kind: 'mountain-rock',
    url: '/assets/biomes/mountain-rock.glb',
    targetHeight: 7.5,
  },
  'city-building-1': {
    kind: 'city-building-1',
    url: '/assets/biomes/city-building-1.glb',
    targetHeight: 30,
  },
  'city-building-2': {
    kind: 'city-building-2',
    url: '/assets/biomes/city-building-2.glb',
    targetHeight: 42,
  },
};

const GLB_MAGIC = 0x46546c67; // "glTF" little-endian
const loader = new GLTFLoader();
const modelCache = new Map<BiomePropKind, Promise<THREE.Object3D | null>>();

function normalizeLoadedModel(scene: THREE.Object3D, targetHeight: number): THREE.Group {
  const wrapper = new THREE.Group();
  scene.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(scene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const rawHeight = size.y > 0.0001 ? size.y : Math.max(size.x, size.z, 1);
  const scale = targetHeight / rawHeight;

  scene.scale.multiplyScalar(scale);
  scene.position.set(
    -center.x * scale,
    -box.min.y * scale,
    -center.z * scale,
  );
  wrapper.add(scene);
  return wrapper;
}

/**
 * Safely loads an optional drop-in `.glb` prop from `public/assets/biomes/<kind>.glb`.
 * Validates binary GLB magic bytes before parsing so missing files fall back silently to procedural geometry
 * even under Vite's SPA fallback (which serves `index.html` with 200 OK for missing URLs).
 */
export function loadBiomePropModel(kind: BiomePropKind): Promise<THREE.Object3D | null> {
  const cached = modelCache.get(kind);
  if (cached) {
    return cached;
  }

  const spec = BIOME_PROP_ASSET_SPECS[kind];
  const promise = (async (): Promise<THREE.Object3D | null> => {
    if (typeof fetch === 'undefined') {
      return null;
    }
    try {
      const response = await fetch(spec.url);
      if (!response.ok) {
        return null;
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (contentType.includes('text/html')) {
        return null;
      }
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength < 12) {
        return null;
      }
      const header = new DataView(buffer).getUint32(0, true);
      if (header !== GLB_MAGIC) {
        return null;
      }

      const gltf = await loader.parseAsync(buffer, '/assets/biomes/');
      return normalizeLoadedModel(gltf.scene, spec.targetHeight);
    } catch {
      return null;
    }
  })();

  modelCache.set(kind, promise);
  return promise;
}
