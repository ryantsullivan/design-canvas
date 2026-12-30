import { useEffect, useRef } from 'react';
import { Text } from '@kit';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export default function Scene() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(400, 240);
    host.append(renderer.domElement);
    const scene = new THREE.Scene();
    const light = new THREE.PMREMGenerator(renderer);
    scene.environment = light.fromScene(new RoomEnvironment(), 0.04).texture;
    const accent = getComputedStyle(host).getPropertyValue('--color-accent').trim();
    const box = new THREE.Mesh(
      new RoundedBoxGeometry(1, 1, 1, 4, 0.1),
      new THREE.MeshBasicMaterial({ color: accent }),
    );
    scene.add(box);
    const camera = new THREE.PerspectiveCamera(40, 400 / 240, 0.1, 10);
    camera.position.set(0, 0, 3);
    const controls = new OrbitControls(camera, renderer.domElement);
    // It stops after a while. Without a graphics card it would slow down every test beside this one.
    let left = 30;
    renderer.setAnimationLoop((time) => {
      box.rotation.y = time / 4000;
      renderer.render(scene, camera);
      if (--left === 0) renderer.setAnimationLoop(null);
    });
    return () => {
      controls.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);
  return (
    <div>
      <Text>The new sensor</Text>
      <div ref={ref} />
    </div>
  );
}
