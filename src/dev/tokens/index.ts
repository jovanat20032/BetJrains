import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  IDE_TOKENS,
  createDoubleTokenModel,
  createIdeTokenMesh,
  createIdeTokenPalette,
  type IdeTokenSpec,
} from '../../assets/ideTokens';

// Exact 4 / 5 / 4 row layout matching the reference showcase
const ROW_LAYOUT: readonly number[] = [4, 5, 4];

async function exportObjectGlb(object: THREE.Object3D, filename: string): Promise<void> {
  const exporter = new GLTFExporter();
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      object,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result);
        } else {
          const json = JSON.stringify(result);
          resolve(new TextEncoder().encode(json).buffer);
        }
      },
      (err) => reject(err),
      { binary: true },
    );
  });

  const blob = new Blob([buffer], { type: 'model/gltf-binary' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportTokenGlb(spec: IdeTokenSpec): Promise<void> {
  const mesh = createIdeTokenMesh(spec.id, { textureSize: 512 });
  try {
    await exportObjectGlb(mesh, `token-${spec.id}.glb`);
  } finally {
    mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if ('map' in mat && mat.map instanceof THREE.Texture) {
        mat.map.dispose();
      }
      mat.dispose();
    }
  }
}

async function exportDoubleTokenGlb(): Promise<void> {
  const model = createDoubleTokenModel({ textureSize: 512 });
  try {
    await exportObjectGlb(model.group, 'token-2x.glb');
  } finally {
    model.dispose();
  }
}

export function mountTokenShowcase(container: HTMLElement): () => void {
  container.innerHTML = '';

  const root = document.createElement('div');
  root.style.cssText =
    'position:relative;width:100vw;height:100vh;overflow:hidden;background:radial-gradient(circle at 50% 25%, #232b38 0%, #11161f 75%);color:#f8fafc;font-family:"Inter",system-ui,sans-serif;display:flex;flex-direction:column;';

  const header = document.createElement('div');
  header.style.cssText =
    'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;background:rgba(12,16,24,0.72);backdrop-filter:blur(10px);border-bottom:1px solid rgba(255,255,255,0.08);z-index:2;';

  const titleWrap = document.createElement('div');
  titleWrap.innerHTML = `
    <div style="font-size:18px;font-weight:800;letter-spacing:-0.02em;">BetJrains — 3D IDE Tokens (${IDE_TOKENS.length}) + 2X Multiplier Power-Up</div>
    <div style="font-size:12px;color:#94a3b8;margin-top:2px;">Drag to orbit all tokens • Click any badge below to export a standalone .GLB</div>
  `;

  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';

  const spinBtn = document.createElement('button');
  spinBtn.type = 'button';
  spinBtn.textContent = 'Pause Spin';
  spinBtn.style.cssText =
    'padding:8px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.08);color:#fff;font-weight:600;font-size:13px;cursor:pointer;';

  const export2xBtn = document.createElement('button');
  export2xBtn.type = 'button';
  export2xBtn.textContent = 'Download 2X .GLB';
  export2xBtn.style.cssText =
    'padding:8px 14px;border-radius:10px;border:1px solid rgba(255,216,77,0.6);background:linear-gradient(135deg,#ffe26a,#ff9a1f);color:#140d00;font-weight:800;font-size:13px;cursor:pointer;';

  const exportAllBtn = document.createElement('button');
  exportAllBtn.type = 'button';
  exportAllBtn.textContent = 'Download All 14 .GLB';
  exportAllBtn.style.cssText =
    'padding:8px 14px;border-radius:10px;border:0;background:linear-gradient(135deg,#21d789,#087cfa);color:#04111d;font-weight:800;font-size:13px;cursor:pointer;';

  const playLink = document.createElement('a');
  playLink.href = '/dev/game';
  playLink.textContent = 'Test in 3D Race →';
  playLink.style.cssText =
    'padding:8px 14px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#e2e8f0;text-decoration:none;font-weight:600;font-size:13px;';

  actions.append(spinBtn, export2xBtn, exportAllBtn, playLink);
  header.append(titleWrap, actions);

  const stage = document.createElement('div');
  stage.style.cssText = 'position:relative;flex:1;min-height:0;cursor:grab;touch-action:none;';

  const footer = document.createElement('div');
  footer.style.cssText =
    'display:flex;flex-wrap:wrap;justify-content:center;gap:8px;padding:12px 16px;background:rgba(12,16,24,0.8);border-top:1px solid rgba(255,255,255,0.08);z-index:2;';

  const doubleFooterBtn = document.createElement('button');
  doubleFooterBtn.type = 'button';
  doubleFooterBtn.title = 'Download 2X Double Tokens Power-Up (.glb)';
  doubleFooterBtn.innerHTML =
    '<span style="display:inline-block;width:9px;height:9px;border-radius:3px;background:#ffd447;margin-right:6px;"></span><strong>2X</strong> <span style="opacity:0.8;font-size:11px;">.glb</span>';
  doubleFooterBtn.style.cssText =
    'padding:6px 10px;border-radius:8px;border:1px solid rgba(255,212,71,0.55);background:rgba(255,212,71,0.14);color:#ffe98a;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;';
  doubleFooterBtn.addEventListener('click', () => {
    void exportDoubleTokenGlb();
  });
  footer.appendChild(doubleFooterBtn);

  for (const spec of IDE_TOKENS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.title = `Download ${spec.name} (.glb)`;
    btn.innerHTML = `<span style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${spec.rimColor};margin-right:6px;"></span><strong>${spec.code}</strong> <span style="opacity:0.7;font-size:11px;">.glb</span>`;
    btn.style.cssText =
      'padding:6px 10px;border-radius:8px;border:1px solid rgba(255,255,255,0.14);background:rgba(255,255,255,0.06);color:#f8fafc;font-size:12px;cursor:pointer;display:inline-flex;align-items:center;';
    btn.addEventListener('click', () => {
      void exportTokenGlb(spec);
    });
    footer.appendChild(btn);
  }

  root.append(header, stage, footer);
  container.appendChild(root);

  // Three.js 3D showcase scene
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 100);
  camera.position.set(0, 0.2, 13.8);
  camera.lookAt(0, 0, 0);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;';
  stage.appendChild(renderer.domElement);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.2);
  scene.add(hemi);
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
  keyLight.position.set(6, 10, 12);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x88ccff, 0.75);
  rimLight.position.set(-8, -6, 6);
  scene.add(rimLight);

  const palette = createIdeTokenPalette(512);
  const doubleToken = createDoubleTokenModel({ geometry: palette.geometry, textureSize: 512 });

  // Place the 2X Double-Tokens hero power-up on the left, and the 4-5-4 IDE grid to the right
  doubleToken.group.position.set(-5.3, 0, 0.4);
  doubleToken.group.scale.setScalar(1.22);
  scene.add(doubleToken.group);

  const tokenMeshes: THREE.Mesh[] = [];
  const spacingX = 2.15;
  const spacingY = 2.18;
  const gridOffsetX = 1.6;

  let idx = 0;
  for (let row = 0; row < ROW_LAYOUT.length; row++) {
    const count = ROW_LAYOUT[row];
    const rowY = (1 - row) * spacingY;
    const startX = gridOffsetX - ((count - 1) * spacingX) / 2;

    for (let col = 0; col < count && idx < palette.sets.length; col++, idx++) {
      const set = palette.sets[idx];
      const mesh = new THREE.Mesh(palette.geometry, set.materials);
      mesh.position.set(startX + col * spacingX, rowY, 0);
      mesh.name = `ide-token-${set.spec.id}`;
      scene.add(mesh);
      tokenMeshes.push(mesh);
    }
  }

  let autoSpin = true;
  let userRotX = 0.14;
  let userRotY = 0;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  spinBtn.addEventListener('click', () => {
    autoSpin = !autoSpin;
    spinBtn.textContent = autoSpin ? 'Pause Spin' : 'Resume Spin';
  });

  export2xBtn.addEventListener('click', () => {
    void exportDoubleTokenGlb();
  });

  exportAllBtn.addEventListener('click', async () => {
    exportAllBtn.disabled = true;
    exportAllBtn.textContent = 'Exporting 14 .GLB...';
    try {
      await exportDoubleTokenGlb();
      await new Promise((r) => setTimeout(r, 140));
      for (const spec of IDE_TOKENS) {
        await exportTokenGlb(spec);
        await new Promise((r) => setTimeout(r, 140));
      }
    } finally {
      exportAllBtn.disabled = false;
      exportAllBtn.textContent = 'Download All 14 .GLB';
    }
  });

  const onPointerDown = (e: PointerEvent) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    stage.style.cursor = 'grabbing';
    stage.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    userRotY += dx * 0.01;
    userRotX = THREE.MathUtils.clamp(userRotX + dy * 0.01, -1.1, 1.1);
  };
  const onPointerUp = (e: PointerEvent) => {
    dragging = false;
    stage.style.cursor = 'grab';
    if (stage.hasPointerCapture(e.pointerId)) {
      stage.releasePointerCapture(e.pointerId);
    }
  };

  stage.addEventListener('pointerdown', onPointerDown);
  stage.addEventListener('pointermove', onPointerMove);
  stage.addEventListener('pointerup', onPointerUp);
  stage.addEventListener('pointercancel', onPointerUp);

  const handleResize = () => {
    const w = Math.max(1, stage.clientWidth);
    const h = Math.max(1, stage.clientHeight);
    camera.aspect = w / h;
    camera.position.z = w / h < 1.55 ? 14.2 * (1.55 / Math.max(0.6, w / h)) : 13.6;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  };
  const ro = new ResizeObserver(handleResize);
  ro.observe(stage);
  handleResize();

  let rafId = 0;
  let lastTs = performance.now();
  let elapsed = 0;

  const tick = (now: number) => {
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    if (autoSpin && !dragging) {
      elapsed += dt;
    }

    // Animate the hero 2X power-up with counter-rotating orbital ring & gentle levitation
    doubleToken.group.position.y = Math.sin(elapsed * 2.2) * 0.16;
    doubleToken.core.rotation.y = userRotY + (autoSpin ? elapsed * 0.85 : 0);
    doubleToken.core.rotation.x = userRotX + Math.sin(elapsed * 1.4) * 0.1;
    doubleToken.ring.rotation.z = elapsed * 1.45;
    doubleToken.ring.rotation.y = userRotY - elapsed * 0.55;

    for (let i = 0; i < tokenMeshes.length; i++) {
      const m = tokenMeshes[i];
      const phase = i * 0.35;
      m.rotation.y = userRotY + Math.sin(elapsed * 0.9 + phase) * 0.55 + (autoSpin ? elapsed * 0.45 : 0);
      m.rotation.x = userRotX + Math.sin(elapsed * 1.1 + phase) * 0.08;
    }

    renderer.render(scene, camera);
  };
  rafId = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(rafId);
    ro.disconnect();
    stage.removeEventListener('pointerdown', onPointerDown);
    stage.removeEventListener('pointermove', onPointerMove);
    stage.removeEventListener('pointerup', onPointerUp);
    stage.removeEventListener('pointercancel', onPointerUp);
    doubleToken.dispose();
    palette.dispose();
    renderer.dispose();
    container.innerHTML = '';
  };
}
