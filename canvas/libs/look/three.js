// `three` as the engine's own renderer has it, which draws no 3D: the whole library, but for the parts
// that need a graphics card.
export * from 'three:whole';
export { PMREMGenerator, WebGLRenderer } from 'three:card';
