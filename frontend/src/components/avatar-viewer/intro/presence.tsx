import { Component, useMemo, type ReactNode } from "react";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { extend, useLoader } from "@react-three/fiber";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { Vector3 } from "three";

const Rounded = extend(RoundedBoxGeometry);

function Hand({ side }: { side: number }) {
  const { scene } = useLoader(GLTFLoader, "/intro/hand.glb");
  const hand = useMemo(() => {
    const instance = scene.clone();
    instance.traverse((obj) => {
      obj.castShadow = true;
      obj.receiveShadow = true;
    });
    return instance;
  }, [scene]);
  return (
    <group
      position={[side === 1 ? 0.13 : 0.112, 0.032, side * 0.223]}
      rotation-y={side === 1 ? -0.22 : 0.31}
      scale={[1, 1, side]}
    >
      <mesh position={[0.211, -0.002, 0]} castShadow>
        <Rounded args={[0.21, 0.065, 0.098, 3, 0.034]} />
        <meshStandardMaterial color="#526277" />
      </mesh>
      <mesh position={[0.092, -0.004, 0]} castShadow>
        <Rounded args={[0.065, 0.053, 0.084, 4, 0.022]} />
        <meshStandardMaterial color="#ede9e0" />
      </mesh>
      <mesh position={[0.088, 0.0225, 0.014]}>
        <cylinderGeometry args={[0.005, 0.005, 0.002, 12]} />
        <meshStandardMaterial color="#b69554" metalness={0.64} />
      </mesh>
      <mesh position={[0.088, 0.024, 0.014]}>
        <cylinderGeometry args={[0.0038, 0.0038, 0.001, 16]} />
        <meshStandardMaterial
          color="#eddbb2"
          metalness={0.45}
          roughness={0.3}
        />
      </mesh>
      <mesh position={[0, -0.0319, 0]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[0.315, 0.224]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          vertexShader={`
          varying vec2 point;
          void main(){point=uv*2.0-1.0;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}
        `}
          fragmentShader={`
          varying vec2 point;
          void main(){float r=length(point*vec2(0.95,1.22));gl_FragColor=vec4(0.07,0.03,0.01,0.48*(1.0-smoothstep(0.24,0.94,r)));}
        `}
        />
      </mesh>
      <primitive object={hand} dispose={null} />
    </group>
  );
}

// The optional hand mesh must never block a seated interview on a failed request.
export class PresenceBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function Presence({ desk }: { desk: Vector3 }) {
  return (
    <group position={[desk.x, desk.y - 0.021, desk.z]}>
      <Hand side={-1} />
      <Hand side={1} />
      <group rotation-y={-0.08}>
        <mesh position={[0, 0.008, 0]} castShadow>
          <Rounded args={[0.223, 0.016, 0.157, 2, 0.006]} />
          <meshStandardMaterial color="#243f3b" />
        </mesh>
        <mesh position={[0, 0.016, 0]}>
          <Rounded args={[0.213, 0.002, 0.148, 2, 0.001]} />
          <meshStandardMaterial color="#fff5d8" />
        </mesh>
        {Array.from({ length: 16 }, (_, i) => (
          <mesh key={i} position={[-0.074 + i * 0.011, 0.0171, 0]}>
            <boxGeometry args={[0.0012, 0.0001, 0.123]} />
            <meshStandardMaterial color="#b7b5a7" />
          </mesh>
        ))}
      </group>
    </group>
  );
}
