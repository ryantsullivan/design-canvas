# Motion, film, shaders and 3D

Read this before an artboard moves, plays a film or a sound, or draws with the graphics card. Everything
here comes with the canvas and works offline.

| For                                   | Use                                                          |
| ------------------------------------- | ------------------------------------------------------------ |
| Hover, focus, a small change of state | CSS transitions                                              |
| Entrances, gestures, lists that move  | `import { motion, AnimatePresence } from 'motion/react'`     |
| Film and sound                        | `<video>` and `<audio>` with a file from `assets/`           |
| A shader                              | A `<canvas>` with `getContext('webgl2')` in a `useEffect`    |
| A 3D scene                            | `import * as THREE from 'three'`, with the parts named below |

From `three/addons/` there are `controls/OrbitControls.js`, `environments/RoomEnvironment.js` and
`geometries/RoundedBoxGeometry.js`, and no others. A model file such as `.glb` cannot be loaded: build the
shape from geometries.

## Rules

- **Move for a reason.** Motion shows where something came from or that something happened. One entrance
  for a screen is enough. Keep it under about 0.4 seconds in a product, and longer only in a visual.
- **Take the colours from the kit.** A shader and a scene cannot read `var(--color-accent)`. Read the
  value with `getComputedStyle(element).getPropertyValue('--color-accent')` as the effect starts.
- **Respect people who turned motion off.** Wrap the artboard in
  `<MotionConfig reducedMotion="user">`. In a loop of your own, draw one still picture when
  `matchMedia('(prefers-reduced-motion: reduce)').matches`.
- **Clean up.** Return a function from the effect that cancels the animation frame and calls `dispose()`
  on the renderer, geometries and materials. The artboard starts again with every change.
- **Take the time from the frame**, the number `requestAnimationFrame` or `setAnimationLoop` gives, and
  never count frames. Do not use `Math.random()` for what is drawn in each frame.
- **Films start muted**: `autoPlay muted loop playsInline`. Give a film that says something `controls`
  and a `poster`.
- **One or two canvases with 3D or a shader on a design at a time.** A browser stops the oldest when there
  are about 16.

## A 3D scene

```tsx
const ref = useRef<HTMLDivElement>(null);
useEffect(() => {
  const host = ref.current!;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(host.clientWidth, host.clientHeight);
  host.append(renderer.domElement);
  // The scene, its light, and a camera.
  renderer.setAnimationLoop((time) => {
    model.rotation.y = time / 4000;
    renderer.render(scene, camera);
  });
  return () => {
    renderer.dispose();
    renderer.domElement.remove();
  };
}, []);
```

## An animation to export as a video

- Give the artboard the size of the video, such as 1920 by 1080 or 1080 by 1080, the kind `visual`, and
  `animation: { seconds }`: how long it runs until its last picture has stood long enough to read. That
  makes it an animation, which the `export` tool makes an MP4 of with `format: "mp4"`.
- It starts when it is drawn and needs no press. For a loop, let the last picture lead into the first.
- All the ways to move that are named here are recorded, films included, but no sound.

## Seeing it

`look` draws motion as it stands after two seconds. It cannot draw a film, a shader or a 3D scene, and
leaves their place empty and says so under `missing`. Do not report such an artboard as checked: say that
you have not seen that part, and ask the person how it looks on the canvas.
