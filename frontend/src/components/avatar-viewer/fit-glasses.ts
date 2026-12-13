import {
  Box3,
  MathUtils,
  Mesh,
  Ray,
  Vector3,
  type Object3D,
  type BufferGeometry,
} from "three";

// Avaturn exports the frame, lenses and face in the same +Z bind space.
// Measure overlap once, before skinning, without moving the temple tips.
export function fitGlasses(root: Object3D) {
  const parts = new Map<string, BufferGeometry>();
  root.traverse((obj) => {
    if (obj instanceof Mesh && !Array.isArray(obj.material))
      parts.set(obj.material.name, obj.geometry);
  });
  const face = parts.get("Head"),
    frame = parts.get("avaturn_glasses_0_material"),
    lens = parts.get("avaturn_glasses_1_material");
  if (!face?.index || !frame || !lens) return;
  lens.computeBoundingBox();
  const bounds = lens.boundingBox!.clone();
  const front = bounds.min.z;
  if (front <= 0 || bounds.max.x - bounds.min.x > 0.22) return;
  bounds.expandByScalar(0.01);
  bounds.max.z += 0.025;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  const ray = new Ray(new Vector3(), new Vector3(0, 0, -1));
  const points = face.getAttribute("position"),
    rim = frame.getAttribute("position");
  const candidates: Vector3[] = [];
  for (let i = 0; i < rim.count; i++) {
    const point = new Vector3().fromBufferAttribute(rim, i);
    if (bounds.containsPoint(point)) candidates.push(point);
  }
  let overlap = 0;
  const box = new Box3();
  for (let i = 0; i < face.index.count; i += 3) {
    a.fromBufferAttribute(points, face.index.getX(i));
    b.fromBufferAttribute(points, face.index.getX(i + 1));
    c.fromBufferAttribute(points, face.index.getX(i + 2));
    box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
    if (!box.intersectsBox(bounds)) continue;
    for (const p of candidates) {
      if (
        p.x < box.min.x ||
        p.x > box.max.x ||
        p.y < box.min.y ||
        p.y > box.max.y
      )
        continue;
      ray.origin.set(p.x, p.y, 1);
      if (ray.intersectTriangle(a, b, c, false, hit))
        overlap = Math.max(overlap, hit.z - p.z);
    }
  }
  if (overlap <= 0 || overlap > 0.016) return;
  const shift = overlap + 0.0015;
  for (const part of [frame, lens]) {
    const vertices = part.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
      const z = vertices.getZ(i);
      vertices.setZ(
        i,
        z + shift * MathUtils.smoothstep(z, front - 0.09, front - 0.01),
      );
    }
    vertices.needsUpdate = true;
    part.computeBoundingBox();
    part.computeBoundingSphere();
  }
}
