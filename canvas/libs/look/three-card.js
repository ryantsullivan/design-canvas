// What the engine's own renderer has in place of the parts of `three` that need a graphics card: a
// renderer that leaves its canvas empty. An artboard then draws all that is around its scene. It asks
// for nothing of `three`, since an app can bring its own.

/** Takes any call and gives itself back, so that whatever a scene sets up goes on. */
const nothing = () =>
  new Proxy(function () {}, {
    get: (_, key) =>
      key === Symbol.toPrimitive ? () => 0 : key === 'then' ? undefined : nothing(),
    apply: () => nothing(),
    construct: () => nothing(),
    set: () => true,
  });

export class WebGLRenderer {
  constructor({ canvas } = {}) {
    const domElement = canvas ?? document.createElement('canvas');
    let frame = 0;
    const own = {
      domElement,
      // `WebGLCoordinateSystem`, in every version.
      coordinateSystem: 2000,
      // It has the size it is given, as the real one does.
      setSize(width, height, style = true) {
        domElement.width = width;
        domElement.height = height;
        if (!style) return;
        domElement.style.width = `${width}px`;
        domElement.style.height = `${height}px`;
      },
      // What a scene does in its loop can also place words beside it.
      setAnimationLoop(draw) {
        cancelAnimationFrame(frame);
        const next = (time) => {
          frame = requestAnimationFrame(next);
          draw(time);
        };
        if (draw) frame = requestAnimationFrame(next);
      },
      compileAsync: async (scene) => scene,
      dispose: () => cancelAnimationFrame(frame),
    };
    return new Proxy(this, {
      get: (_, key) => (Object.hasOwn(own, key) ? own[key] : nothing()),
      set: (_, key, value) => {
        if (key !== 'domElement') own[key] = value;
        return true;
      },
    });
  }
}

/** Makes textures with the graphics card, for light from all around. */
export class PMREMGenerator {
  constructor() {
    return nothing();
  }
}
