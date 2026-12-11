import * as THREE from 'three';

const lampGeometry = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/**
 * The converted car assets combine front and rear lenses into the same material.
 * Divide that existing surface by its longitudinal position. Interior reflectors
 * stay neutral and no extra geometry is placed over the bumpers.
 */
function separateLenses(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const cached = lampGeometry.get(source);
  if (cached) return cached;

  const position = source.getAttribute('position');
  const index = source.getIndex();
  const surfaces: [number[], number[], number[]] = [[], [], []];
  const count = index?.count ?? position.count;
  for (let i = 0; i + 2 < count; i += 3) {
    const a = index?.getX(i) ?? i;
    const b = index?.getX(i + 1) ?? i + 1;
    const c = index?.getX(i + 2) ?? i + 2;
    const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3;
    const y = (position.getY(a) + position.getY(b) + position.getY(c)) / 3;
    // Keep high-mounted reflectors/roof geometry out of the lit lens groups.
    const channel = y > 1.2 ? 0 : z > 1.8 ? 1 : z < -1.78 ? 2 : 0;
    surfaces[channel].push(a, b, c);
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    geometry.setAttribute(name, attribute);
  }
  geometry.setIndex(surfaces.flat());
  let start = 0;
  surfaces.forEach((indices, materialIndex) => {
    if (indices.length > 0) geometry.addGroup(start, indices.length, materialIndex);
    start += indices.length;
  });
  geometry.boundingBox = source.boundingBox;
  geometry.boundingSphere = source.boundingSphere;
  lampGeometry.set(source, geometry);
  return geometry;
}

export function prepareVehicleMaterials(
  root: THREE.Object3D,
  tint: string,
  head: THREE.MeshStandardMaterial,
  tail: THREE.MeshStandardMaterial,
  castShadow: boolean,
): void {
  const tuned = new Map<THREE.Material, THREE.Material>();
  const tune = (source: THREE.Material): THREE.Material => {
    const cached = tuned.get(source);
    if (cached) return cached;
    const standard = source as THREE.MeshStandardMaterial;
    if (!standard.isMeshStandardMaterial) return source;
    const material = standard.clone() as THREE.MeshPhysicalMaterial;
    if (source.name === 'Car_Paint') {
      material.color.set(tint);
      material.roughness = 0.29;
      material.metalness = 0.16;
      material.envMapIntensity = 0.78;
      if (material.isMeshPhysicalMaterial) {
        material.clearcoat = 0.5;
        material.clearcoatRoughness = 0.3;
        material.specularIntensity = 0.65;
        material.specularColor.set('#ffffff');
      }
    } else if (/glass/i.test(source.name)) {
      material.color.set('#53677b').multiplyScalar(0.58);
      material.metalness = 0.04;
      material.roughness = 0.31;
      material.envMapIntensity = 0.57;
      if (material.isMeshPhysicalMaterial) {
        material.clearcoat = 0.16;
        material.clearcoatRoughness = 0.28;
      }
      if (source.name === 'ftc_glass_met') {
        // The van groups windscreen, lights and trim in overlapping glass shells.
        // Opaque tinted glass keeps their depth ordering stable.
        material.transparent = false;
        material.depthWrite = true;
      }
    } else if (/black|chrome|metal/i.test(source.name)) {
      material.roughness = Math.max(0.32, material.roughness);
      material.envMapIntensity = 0.72;
    }
    tuned.set(source, material);
    return material;
  };

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    const source = mesh.material;
    if (Array.isArray(source)) {
      mesh.material = source.map(tune);
    } else if (source.name === 'Car_HeadLight' || source.name === 'Incendence_MT') {
      mesh.geometry = separateLenses(mesh.geometry);
      mesh.material = [tune(source), head, tail];
    } else if (source.name === 'Car_TailLight') {
      mesh.material = tail;
    } else {
      mesh.material = tune(source);
    }
  });
}
