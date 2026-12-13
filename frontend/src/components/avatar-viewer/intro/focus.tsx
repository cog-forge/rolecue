import { useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { BokehPass } from "three/addons/postprocessing/BokehPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import type { IntroDirector } from "./director";

// Opt-in only. Preserve the renderer's tone mapping and output colour space.
export function Focus({ director }: { director: IntroDirector }) {
  const { gl, scene, camera, size } = useThree();
  const passes = useRef<{ composer: EffectComposer; blur: BokehPass } | null>(
    null,
  );
  useLayoutEffect(() => {
    const composer = new EffectComposer(gl);
    const render = new RenderPass(scene, camera);
    const blur = new BokehPass(scene, camera, {
      focus: 1,
      aperture: 0.0012,
      maxblur: 0.002,
    });
    const output = new OutputPass();
    composer.addPass(render);
    composer.addPass(blur);
    composer.addPass(output);
    passes.current = { composer, blur };
    return () => {
      passes.current = null;
      blur.dispose();
      output.dispose();
      render.dispose();
      composer.dispose();
    };
  }, [gl, scene, camera]);
  useLayoutEffect(
    () => passes.current?.composer.setSize(size.width, size.height),
    [size],
  );
  useFrame(() => {
    if (!passes.current) return;
    const { composer, blur } = passes.current;
    blur.materialBokeh.uniforms.focus.value = director.rig.distance;
    composer.render();
  }, 1);
  return null;
}
