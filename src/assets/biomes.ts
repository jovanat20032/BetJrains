import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BiomeId, BiomePropKind } from '../game/biomes';

export interface BiomePropAssetSpec {
  kind: BiomePropKind;
  biome: BiomeId;
  /** Primary URL inside `public/assets/biomes/<biome>/`. */
  url: string;
  /** Optional alternate URLs so both short (`tree-1.glb`) and prefixed (`forest-tree-1.glb`) names work. */
  fallbackUrls: readonly string[];
  /** Normalized world height in Three.js units so dropped-in models match scene proportions automatically. */
  targetHeight: number;
}

/** Common kit texture atlas filenames searched inside each biome's own subfolder (`public/assets/biomes/<biome>/`). */
const BIOME_PALETTE_CANDIDATES = [
  'variation-a.png',
  'colormap.png',
  'texture.png',
  'palette.png',
] as const;

export const BIOME_PROP_ASSET_SPECS: Record<BiomePropKind, BiomePropAssetSpec> = {
  'forest-tree-1': {
    kind: 'forest-tree-1',
    biome: 'forest',
    url: '/assets/biomes/forest/tree-1.glb',
    fallbackUrls: ['/assets/biomes/forest/forest-tree-1.glb', '/assets/biomes/forest-tree-1.glb'],
    targetHeight: 11,
  },
  'forest-tree-2': {
    kind: 'forest-tree-2',
    biome: 'forest',
    url: '/assets/biomes/forest/tree-2.glb',
    fallbackUrls: ['/assets/biomes/forest/forest-tree-2.glb', '/assets/biomes/forest-tree-2.glb'],
    targetHeight: 9.5,
  },
  'forest-rock': {
    kind: 'forest-rock',
    biome: 'forest',
    url: '/assets/biomes/forest/rock.glb',
    fallbackUrls: ['/assets/biomes/forest/forest-rock.glb', '/assets/biomes/forest-rock.glb'],
    targetHeight: 3.6,
  },
  'desert-cactus': {
    kind: 'desert-cactus',
    biome: 'desert',
    url: '/assets/biomes/desert/cactus.glb',
    fallbackUrls: ['/assets/biomes/desert/desert-cactus.glb', '/assets/biomes/desert-cactus.glb'],
    targetHeight: 5.5,
  },
  'desert-rock': {
    kind: 'desert-rock',
    biome: 'desert',
    url: '/assets/biomes/desert/rock.glb',
    fallbackUrls: ['/assets/biomes/desert/desert-rock.glb', '/assets/biomes/desert-rock.glb'],
    targetHeight: 4.5,
  },
  'desert-mesa': {
    kind: 'desert-mesa',
    biome: 'desert',
    url: '/assets/biomes/desert/mesa.glb',
    fallbackUrls: ['/assets/biomes/desert/desert-mesa.glb', '/assets/biomes/desert-mesa.glb'],
    targetHeight: 16,
  },
  'mountain-peak': {
    kind: 'mountain-peak',
    biome: 'mountains',
    url: '/assets/biomes/mountains/peak.glb',
    fallbackUrls: ['/assets/biomes/mountains/mountain-peak.glb', '/assets/biomes/mountain-peak.glb'],
    targetHeight: 34,
  },
  'mountain-rock': {
    kind: 'mountain-rock',
    biome: 'mountains',
    url: '/assets/biomes/mountains/rock.glb',
    fallbackUrls: ['/assets/biomes/mountains/mountain-rock.glb', '/assets/biomes/mountain-rock.glb'],
    targetHeight: 7.5,
  },
  'city-building-1': {
    kind: 'city-building-1',
    biome: 'city',
    url: '/assets/biomes/city/building-1.glb',
    fallbackUrls: ['/assets/biomes/city/city-building-1.glb', '/assets/biomes/city-building-1.glb'],
    targetHeight: 30,
  },
  'city-building-2': {
    kind: 'city-building-2',
    biome: 'city',
    url: '/assets/biomes/city/building-2.glb',
    fallbackUrls: ['/assets/biomes/city/city-building-2.glb', '/assets/biomes/city-building-2.glb'],
    targetHeight: 42,
  },
};

const GLB_MAGIC = 0x46546c67; // "glTF" little-endian
const PNG_MAGIC = 0x474e5089; // "\x89PNG" little-endian

const biomeLoaders = new Map<BiomeId, GLTFLoader>();
const biomePaletteCache = new Map<BiomeId, Promise<THREE.Texture | null>>();
const modelCache = new Map<BiomePropKind, Promise<THREE.Object3D | null>>();

function getLoaderForBiome(biome: BiomeId): GLTFLoader {
  const existing = biomeLoaders.get(biome);
  if (existing) {
    return existing;
  }

  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    // Allow external texture refs like `Textures/variation-a.png` or `Textures/colormap.png`
    // to resolve flat inside `/assets/biomes/<biome>/<filename>.png`
    const match = url.match(/Textures\/([^/?#]+\.(?:png|webp|jpe?g))$/i);
    if (match) {
      return `/assets/biomes/${biome}/${match[1]}`;
    }
    return url;
  });

  const loader = new GLTFLoader(manager);
  biomeLoaders.set(biome, loader);
  return loader;
}

async function fetchValidPngTexture(url: string): Promise<THREE.Texture | null> {
  if (typeof fetch === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return null;
    }
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) {
      return null;
    }
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength < 8 || new DataView(buffer).getUint32(0, true) !== PNG_MAGIC) {
      return null;
    }

    const blob = new Blob([buffer], { type: 'image/png' });
    const objectUrl = URL.createObjectURL(blob);
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (err) => reject(err);
      img.src = objectUrl;
    });
    URL.revokeObjectURL(objectUrl);

    const texture = new THREE.Texture(image);
    texture.flipY = false;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
  } catch {
    return null;
  }
}

/**
 * Loads the texture palette PNG placed inside a specific biome's folder (`public/assets/biomes/<biome>/`),
 * e.g. `variation-a.png` (Kenney Survival Kit), `colormap.png` (Kenney City/Nature Kit), etc.
 * Each biome folder stays isolated so different asset kits never overwrite each other's textures.
 */
export function loadBiomePaletteTexture(biome: BiomeId): Promise<THREE.Texture | null> {
  const cached = biomePaletteCache.get(biome);
  if (cached) {
    return cached;
  }

  const promise = (async (): Promise<THREE.Texture | null> => {
    for (const filename of BIOME_PALETTE_CANDIDATES) {
      const tex = await fetchValidPngTexture(`/assets/biomes/${biome}/${filename}`);
      if (tex) {
        return tex;
      }
    }
    return null;
  })();

  biomePaletteCache.set(biome, promise);
  return promise;
}

function applyPaletteTextureIfNeeded(scene: THREE.Object3D, paletteTex: THREE.Texture | null): void {
  if (!paletteTex) {
    return;
  }
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) {
      return;
    }
    const geom = child.geometry as THREE.BufferGeometry | undefined;
    const hasUv = Boolean(geom?.attributes?.uv);
    const hasVertexColors = Boolean(geom?.attributes?.color);
    if (!hasUv || hasVertexColors) {
      return;
    }

    const materials = Array.isArray(child.material) ? child.material : [child.material];
    for (const mat of materials) {
      if (
        mat instanceof THREE.MeshStandardMaterial ||
        mat instanceof THREE.MeshPhysicalMaterial ||
        mat instanceof THREE.MeshLambertMaterial ||
        mat instanceof THREE.MeshPhongMaterial ||
        mat instanceof THREE.MeshBasicMaterial
      ) {
        // Attach the biome's palette PNG only when the material has no embedded texture and uses default white color
        const isBlankWhite = mat.color.r > 0.9 && mat.color.g > 0.9 && mat.color.b > 0.9;
        if (!mat.map && isBlankWhite) {
          mat.map = paletteTex;
          mat.needsUpdate = true;
        }
      }
    }
  });
}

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

async function fetchValidGlbBuffer(url: string): Promise<ArrayBuffer | null> {
  try {
    const response = await fetch(url);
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
    return buffer;
  } catch {
    return null;
  }
}

/**
 * Safely loads an optional drop-in `.glb` prop from `public/assets/biomes/<biome>/`.
 * Automatically loads that biome's own texture palette PNG (e.g. `variation-a.png`, `colormap.png`)
 * and normalizes scale + ground pivot.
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

    const candidates = [spec.url, ...spec.fallbackUrls];
    let buffer: ArrayBuffer | null = null;
    let resolvedUrl = spec.url;

    for (const candidate of candidates) {
      const data = await fetchValidGlbBuffer(candidate);
      if (data) {
        buffer = data;
        resolvedUrl = candidate;
        break;
      }
    }

    if (!buffer) {
      return null;
    }

    try {
      const resourcePath = resolvedUrl.slice(0, resolvedUrl.lastIndexOf('/') + 1);
      const loader = getLoaderForBiome(spec.biome);
      const [gltf, paletteTex] = await Promise.all([
        loader.parseAsync(buffer, resourcePath),
        loadBiomePaletteTexture(spec.biome),
      ]);
      applyPaletteTextureIfNeeded(gltf.scene, paletteTex);
      return normalizeLoadedModel(gltf.scene, spec.targetHeight);
    } catch {
      return null;
    }
  })();

  modelCache.set(kind, promise);
  return promise;
}
