import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BiomeId, BiomePropKind } from '../game/biomes';

export interface BiomePropAssetSpec {
  kind: BiomePropKind;
  biome: BiomeId;
  /** Primary URL inside `public/assets/biomes/<biome>/` (null = intentionally procedural, no fetch). */
  url: string | null;
  /** Optional alternate URLs if a file is renamed later. */
  fallbackUrls: readonly string[];
  /** Normalized world height in Three.js units so dropped-in models match scene proportions automatically. */
  targetHeight: number;
  /** Strips giant exported ground planes (e.g. Blender's default "Plane") before computing bounding box. */
  stripFloorPlane?: boolean;
  /** Adds subtle self-illumination so daytime-textured buildings stay crisp in the night City phase. */
  nightGlow?: boolean;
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
    url: '/assets/biomes/forest/tree_pineTallA.glb',
    fallbackUrls: ['/assets/biomes/forest/tree-1.glb'],
    targetHeight: 13.5,
  },
  'forest-tree-2': {
    kind: 'forest-tree-2',
    biome: 'forest',
    url: '/assets/biomes/forest/tree_pineTallC.glb',
    fallbackUrls: ['/assets/biomes/forest/tree-2.glb'],
    targetHeight: 12.5,
  },
  'forest-tree-3': {
    kind: 'forest-tree-3',
    biome: 'forest',
    url: '/assets/biomes/forest/tree_default_dark.glb',
    fallbackUrls: ['/assets/biomes/forest/tree-3.glb'],
    targetHeight: 10.5,
  },
  'forest-tree-4': {
    kind: 'forest-tree-4',
    biome: 'forest',
    url: '/assets/biomes/forest/tree_fat_fall.glb',
    fallbackUrls: ['/assets/biomes/forest/tree-4.glb'],
    targetHeight: 9.5,
  },
  'forest-rock': {
    kind: 'forest-rock',
    biome: 'forest',
    url: '/assets/biomes/forest/rock_largeF.glb',
    fallbackUrls: ['/assets/biomes/forest/rock.glb'],
    targetHeight: 3.4,
  },
  'desert-cactus': {
    kind: 'desert-cactus',
    biome: 'desert',
    url: encodeURI('/assets/biomes/desert/Desert Cactuses by Exceptional_3D - fj2aj4qSCS.glb'),
    fallbackUrls: ['/assets/biomes/desert/cactus.glb'],
    targetHeight: 5.5,
    stripFloorPlane: true,
  },
  'desert-pyramid': {
    kind: 'desert-pyramid',
    biome: 'desert',
    url: encodeURI('/assets/biomes/desert/Pyramid by Poly by Google - c-tEGK9e49p.glb'),
    fallbackUrls: ['/assets/biomes/desert/pyramid.glb'],
    targetHeight: 18,
  },
  'desert-rock': {
    kind: 'desert-rock',
    biome: 'desert',
    url: null,
    fallbackUrls: ['/assets/biomes/desert/rock.glb'],
    targetHeight: 4.5,
  },
  'desert-mesa': {
    kind: 'desert-mesa',
    biome: 'desert',
    // Intentionally procedural terraced sandstone mesa (0 KB bundle overhead)
    url: null,
    fallbackUrls: [],
    targetHeight: 16,
  },
  'mountain-peak': {
    kind: 'mountain-peak',
    biome: 'mountains',
    url: encodeURI('/assets/biomes/mountains/Mountains by Quaternius - w9VBrh7Nz0.glb'),
    fallbackUrls: ['/assets/biomes/mountains/peak.glb'],
    targetHeight: 26,
  },
  'mountain-rock': {
    kind: 'mountain-rock',
    biome: 'mountains',
    url: null,
    fallbackUrls: ['/assets/biomes/mountains/rock.glb'],
    targetHeight: 7.5,
  },
  'city-building-1': {
    kind: 'city-building-1',
    biome: 'city',
    url: '/assets/biomes/city/building-a.glb',
    fallbackUrls: ['/assets/biomes/city/building-1.glb'],
    targetHeight: 18,
    nightGlow: true,
  },
  'city-building-2': {
    kind: 'city-building-2',
    biome: 'city',
    url: '/assets/biomes/city/building-b.glb',
    fallbackUrls: ['/assets/biomes/city/building-2.glb'],
    targetHeight: 20,
    nightGlow: true,
  },
  'city-skyscraper-1': {
    kind: 'city-skyscraper-1',
    biome: 'city',
    url: '/assets/biomes/city/building-skyscraper-a.glb',
    fallbackUrls: [],
    targetHeight: 34,
    nightGlow: true,
  },
  'city-skyscraper-2': {
    kind: 'city-skyscraper-2',
    biome: 'city',
    url: '/assets/biomes/city/building-skyscraper-b.glb',
    fallbackUrls: [],
    targetHeight: 46,
    nightGlow: true,
  },
  'sky-cloud': {
    kind: 'sky-cloud',
    biome: 'mountains',
    url: encodeURI('/assets/biomes/mountains/Cloud by Quaternius - F6DzCxDz6I.glb'),
    fallbackUrls: ['/assets/biomes/mountains/cloud.glb'],
    targetHeight: 5.2,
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

function sanitizeLoadedScene(scene: THREE.Object3D, stripFloorPlane: boolean): void {
  const toRemove: THREE.Object3D[] = [];
  scene.traverse((child) => {
    // Strip embedded Blender/FBX lights and cameras so they don't corrupt scene lighting
    if (child instanceof THREE.Light || child instanceof THREE.Camera) {
      toRemove.push(child);
      return;
    }
    if (stripFloorPlane && /^plane(\.\d+)?$/i.test(child.name)) {
      toRemove.push(child);
    }
  });
  for (const node of toRemove) {
    node.parent?.remove(node);
  }
}

function applyPaletteAndLightingTweaks(
  scene: THREE.Object3D,
  paletteTex: THREE.Texture | null,
  nightGlow: boolean,
): void {
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) {
      return;
    }
    const geom = child.geometry as THREE.BufferGeometry | undefined;
    const hasUv = Boolean(geom?.attributes?.uv);
    const hasVertexColors = Boolean(geom?.attributes?.color);

    const convertMaterial = (mat: THREE.Material): THREE.Material => {
      if (
        mat instanceof THREE.MeshStandardMaterial ||
        mat instanceof THREE.MeshPhysicalMaterial
      ) {
        const isBlankWhite = mat.color.r > 0.9 && mat.color.g > 0.9 && mat.color.b > 0.9;
        const resolvedMap =
          mat.map ?? (paletteTex && hasUv && !hasVertexColors && isBlankWhite ? paletteTex : null);

        let emissive = mat.emissive.clone();
        let emissiveMap = mat.emissiveMap;
        let emissiveIntensity = mat.emissiveIntensity;
        if (nightGlow) {
          if (resolvedMap) {
            emissive = new THREE.Color(0xffffff);
            emissiveMap = resolvedMap;
            emissiveIntensity = 0.28;
          } else {
            emissive = new THREE.Color(0x1b2844);
            emissiveIntensity = 0.25;
          }
        }

        // Convert heavy PBR shader to lightweight Lambert shading for crisp low-poly 60 FPS on mobile
        const fastMat = new THREE.MeshLambertMaterial({
          color: mat.color.clone(),
          map: resolvedMap,
          vertexColors: mat.vertexColors || hasVertexColors,
          transparent: mat.transparent,
          opacity: mat.opacity,
          alphaTest: mat.alphaTest,
          side: mat.side,
          flatShading: mat.flatShading,
          emissive,
          emissiveMap,
          emissiveIntensity,
        });
        mat.dispose();
        return fastMat;
      }

      if (
        mat instanceof THREE.MeshLambertMaterial ||
        mat instanceof THREE.MeshPhongMaterial ||
        mat instanceof THREE.MeshBasicMaterial
      ) {
        if (paletteTex && hasUv && !hasVertexColors) {
          const isBlankWhite = mat.color.r > 0.9 && mat.color.g > 0.9 && mat.color.b > 0.9;
          if (!mat.map && isBlankWhite) {
            mat.map = paletteTex;
            mat.needsUpdate = true;
          }
        }
      }
      return mat;
    };

    if (Array.isArray(child.material)) {
      child.material = child.material.map(convertMaterial);
    } else if (child.material) {
      child.material = convertMaterial(child.material);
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
 * Automatically strips embedded Blender lights/cameras/floor planes, resolves per-biome
 * texture palettes (`colormap.png`, `variation-a.png`), and normalizes scale + ground pivot.
 */
export function loadBiomePropModel(kind: BiomePropKind): Promise<THREE.Object3D | null> {
  const cached = modelCache.get(kind);
  if (cached) {
    return cached;
  }

  const spec = BIOME_PROP_ASSET_SPECS[kind];
  if (!spec.url && spec.fallbackUrls.length === 0) {
    const none = Promise.resolve(null);
    modelCache.set(kind, none);
    return none;
  }

  const promise = (async (): Promise<THREE.Object3D | null> => {
    if (typeof fetch === 'undefined') {
      return null;
    }

    const candidates = spec.url ? [spec.url, ...spec.fallbackUrls] : [...spec.fallbackUrls];
    let buffer: ArrayBuffer | null = null;
    let resolvedUrl = candidates[0];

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
      sanitizeLoadedScene(gltf.scene, Boolean(spec.stripFloorPlane));
      applyPaletteAndLightingTweaks(gltf.scene, paletteTex, Boolean(spec.nightGlow));
      return normalizeLoadedModel(gltf.scene, spec.targetHeight);
    } catch {
      return null;
    }
  })();

  modelCache.set(kind, promise);
  return promise;
}
