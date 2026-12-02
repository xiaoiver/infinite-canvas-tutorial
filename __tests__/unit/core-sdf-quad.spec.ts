import { Rect } from '../../packages/core/src';
import { SDF } from '../../packages/core/src/drawcalls/SDF';
import { sdfQuadContract } from '../helpers/sdf-quad-contract';

sdfQuadContract((device, cache, instanced) => {
  const draw = new SDF(device, cache, null, instanced, 0);
  const shape = new Rect({ width: 20, height: 20, fill: 'red' });
  draw.shapes = [shape];
  return { draw, wireframe: (enabled) => (shape.wireframe = enabled) };
});
