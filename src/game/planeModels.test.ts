import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { createGhostPlaneModel, resolveGhostPlaneId } from './planeModels';

describe('plane model variants', () => {
  it('uses the recorded ghost plane and falls back for legacy ghosts', () => {
    expect(resolveGhostPlaneId('gemini-plane', 'claude-plane')).toBe('gemini-plane');
    expect(resolveGhostPlaneId(undefined, 'claude-plane')).toBe('claude-plane');
  });

  it('clones the selected model with ghost materials without mutating its source', () => {
    const sourceMaterial = new MeshStandardMaterial({ color: 'red' });
    const ghostMaterial = new MeshStandardMaterial({ color: 'white', transparent: true, opacity: 0.35 });
    const source = new Group();
    const sourceMesh = new Mesh(new BoxGeometry(), sourceMaterial);
    sourceMesh.name = 'plane-mesh';
    source.add(sourceMesh);

    const ghost = createGhostPlaneModel(source, ghostMaterial);
    const ghostMesh = ghost.getObjectByName('plane-mesh') as Mesh;

    expect(ghost).not.toBe(source);
    expect(ghostMesh).not.toBe(sourceMesh);
    expect(ghostMesh.geometry).toBe(sourceMesh.geometry);
    expect(ghostMesh.material).toBe(ghostMaterial);
    expect(sourceMesh.material).toBe(sourceMaterial);
  });
});