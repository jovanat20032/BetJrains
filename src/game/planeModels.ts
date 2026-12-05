import { Mesh, type Material, type Object3D } from 'three';
import type { PlaneId } from '../../shared/types';

export function resolveGhostPlaneId(ghostPlaneId: PlaneId | undefined, playerPlaneId: PlaneId): PlaneId {
  return ghostPlaneId ?? playerPlaneId;
}

export function createGhostPlaneModel(model: Object3D, ghostMaterial: Material): Object3D {
  const ghostModel = model.clone(true);
  ghostModel.traverse((child) => {
    if (child instanceof Mesh) child.material = ghostMaterial;
  });
  return ghostModel;
}