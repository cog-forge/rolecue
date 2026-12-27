import type { Ref } from "react";
import type { Group } from "three";

/** Its tip is at the origin and it points up. */
export function Pen({ ref }: { ref: Ref<Group> }) {
  return (
    <group ref={ref}>
      <mesh position={[0, 0.006, 0]}>
        <cylinderGeometry args={[0.0036, 0.0006, 0.012, 14]} />
        <meshStandardMaterial color="#d9b277" metalness={0.9} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.075, 0]} castShadow>
        <cylinderGeometry args={[0.0048, 0.0042, 0.126, 18]} />
        <meshStandardMaterial color="#1d2a38" roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.141, 0]}>
        <cylinderGeometry args={[0.0044, 0.0049, 0.008, 18]} />
        <meshStandardMaterial color="#d9b277" metalness={0.9} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.119, -0.0056]}>
        <boxGeometry args={[0.0022, 0.042, 0.0014]} />
        <meshStandardMaterial color="#d9b277" metalness={0.9} roughness={0.3} />
      </mesh>
    </group>
  );
}
