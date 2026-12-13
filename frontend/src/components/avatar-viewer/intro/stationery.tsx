import { extend } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const Rounded = extend(RoundedBoxGeometry);

// Paint once per mounted prop. Neither the form nor the leather uses candidate data.
function surface(paper: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 768;
  canvas.height = 576;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = paper ? "#fff6df" : "#73402d";
  ctx.fillRect(0, 0, 768, 576);
  if (paper) {
    ctx.translate(384, 288);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = "#204148";
    ctx.font = "bold 30px sans-serif";
    ctx.fillText("INTERVIEW", -235, -245);
    ctx.font = "bold 15px sans-serif";
    ctx.fillText("01    /    ROLECUE", 98, -245);
    ctx.fillRect(-235, -218, 470, 4);
    for (const [i, label] of ["POSITION", "EXPERIENCE", "NOTES"].entries()) {
      ctx.fillText(label, -235, -177 + 83 * i);
      ctx.fillStyle = "#bcab8c";
      ctx.fillRect(-235, -139 + 83 * i, 470, 1.6);
      ctx.fillStyle = "#34545f";
    }
    for (let y = 86; y < 354; y += 59) ctx.fillRect(-235, y, 470, 0.8);
  } else {
    const layer = ctx.getImageData(0, 0, 768, 576);
    let seed = 42;
    for (let i = 0; i < layer.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const grain = (seed / 2147483647 - 0.5) * 47;
      for (let c = 0; c < 3; c++) layer.data[i + c] += grain;
    }
    ctx.putImageData(layer, 0, 0);
    ctx.strokeStyle = "#dda46f";
    ctx.lineWidth = 2.4;
    ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.roundRect(15, 15, 738, 546, 14);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "#422419";
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 6, 756, 564);
    ctx.strokeStyle = "#e4b370";
    ctx.lineWidth = 6;
    ctx.translate(384, 288);
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-36, -36, 72, 72);
    ctx.strokeRect(-20, -20, 40, 40);
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function Stationery() {
  const [leather, paper] = useMemo(() => [surface(false), surface(true)], []);
  useEffect(
    () => () => {
      leather.dispose();
      paper.dispose();
    },
    [leather, paper],
  );
  return (
    <>
      <mesh castShadow receiveShadow>
        <Rounded args={[0.305, 0.012, 0.225, 3, 0.005]} />
        <meshStandardMaterial
          map={leather}
          bumpMap={leather}
          bumpScale={0.00065}
          roughness={0.54}
        />
      </mesh>
      <mesh position={[0, 0, -0.105]}>
        <Rounded args={[0.306, 0.017, 0.019, 2, 0.005]} />
        <meshStandardMaterial color="#40231b" roughness={0.42} />
      </mesh>
      {[-0.124, 0.124].map((x) => (
        <mesh key={x} position={[x, 0, -0.105]}>
          <Rounded args={[0.008, 0.018, 0.02, 2, 0.004]} />
          <meshStandardMaterial
            color="#dfa459"
            metalness={0.68}
            roughness={0.32}
          />
        </mesh>
      ))}
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[0, 0.007 + i * 0.0018, 0]} receiveShadow>
          <Rounded
            args={[0.287 - i * 0.001, 0.0018, 0.191 - i * 0.001, 1, 0.0007]}
          />
          <meshStandardMaterial
            map={i === 2 ? paper : null}
            color={i === 2 ? "#ffffff" : i ? "#cfb995" : "#f8efda"}
          />
        </mesh>
      ))}
      <mesh position={[0.138, 0.014, 0]} castShadow>
        <Rounded args={[0.022, 0.006, 0.085, 2, 0.0025]} />
        <meshStandardMaterial
          color="#cfaa62"
          metalness={0.72}
          roughness={0.33}
        />
      </mesh>
      <mesh position={[0.143, 0.019, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.004, 0.004, 0.068, 12]} />
        <meshStandardMaterial color="#976338" metalness={0.6} />
      </mesh>
    </>
  );
}
