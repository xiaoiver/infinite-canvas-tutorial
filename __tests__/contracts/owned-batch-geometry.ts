/** Ownership must not depend on whether material initialization completed. */
export function ownedBatchGeometryContract(makeDraw: () => any) {
  it.each([false, true])(
    'releases each owned buffer once with program=%s',
    (initialized) => {
      const draw = makeDraw();
      const index = { destroy: jest.fn() },
        vertex = { destroy: jest.fn() };
      Object.assign(draw, {
        indexBuffer: index,
        vertexBuffers: [vertex],
        vertexBufferDatas: [new Float32Array(8)],
        ...(initialized ? { program: {} } : {}),
      });
      draw.destroy();
      draw.destroy();
      expect(index.destroy).toHaveBeenCalledTimes(1);
      expect(vertex.destroy).toHaveBeenCalledTimes(1);
      expect(draw.indexBuffer).toBeUndefined();
      expect(draw.vertexBuffers).toEqual([]);
      expect(draw.vertexBufferDatas).toEqual([]);
    },
  );
}
