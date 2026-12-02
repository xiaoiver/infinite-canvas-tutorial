import { Wireframe, type Entity } from '../../packages/ecs/src';
import { SDF } from '../../packages/ecs/src/drawcalls/SDF';
import { sdfQuadContract } from '../helpers/sdf-quad-contract';

sdfQuadContract((device, cache, instanced) => {
  const draw = new SDF(device, null, cache, null, instanced, 0, null);
  let enabled = false;
  draw.shapes = [
    {
      has: (type) => type === Wireframe,
      hasSomeOf: () => false,
      read: () => ({ enabled }),
    } as unknown as Entity,
  ];
  return {
    draw,
    wireframe: (value) => {
      enabled = value;
    },
  };
});
