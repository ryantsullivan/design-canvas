import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/** A mark over a point of the scene, put there by the scene's own loop once its shaders are ready. */
export default function Labelled() {
  const host = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const renderer = new THREE.WebGLRenderer({ alpha: true });
    renderer.setSize(400, 300);
    host.current!.append(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 400 / 300, 0.1, 10);
    camera.position.set(0, 0, 3);
    camera.updateMatrixWorld();
    const room = new THREE.WebGLCubeRenderTarget(16);
    new THREE.CubeCamera(0.1, 10, room).update(renderer, scene);
    let left = 30;
    void renderer.compileAsync(scene, camera).then(() =>
      renderer.setAnimationLoop(() => {
        const at = new THREE.Vector3(0.5, 0, 0).project(camera);
        mark.current!.style.left = `${(at.x * 200 + 200).toFixed()}px`;
        renderer.render(scene, camera);
        // Without a graphics card it would slow down every test beside this one.
        if (--left === 0) renderer.setAnimationLoop(null);
      }),
    );
    return () => {
      renderer.setAnimationLoop(null);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);
  return (
    <div ref={host}>
      <div
        ref={mark}
        style={{
          position: 'absolute',
          top: 130,
          left: 0,
          width: 40,
          height: 40,
          background: 'var(--color-danger)',
        }}
      />
    </div>
  );
}
