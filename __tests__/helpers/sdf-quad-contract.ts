/** Shared GPU ownership contract for the two SDF implementations. */
export function sdfQuadContract(
  make: (
    device: any,
    cache: any,
    instanced: boolean,
  ) => {
    draw: any;
    wireframe: (enabled: boolean) => void;
  },
) {
  function scene(instanced = false) {
    const buffers: any[] = [];
    const failure = new Error('allocation failed');
    let failAfter = Infinity;
    const device = {
      queryVendorInfo: () => ({ platformString: 'WebGL2' }),
      setResourceName: jest.fn(),
      createBuffer: jest.fn(({ viewOrSize }) => {
        if (--failAfter === 0) throw failure;
        const bytes =
          typeof viewOrSize === 'number'
            ? new Uint8Array(viewOrSize)
            : new Uint8Array(
                viewOrSize.buffer.slice(
                  viewOrSize.byteOffset,
                  viewOrSize.byteOffset + viewOrSize.byteLength,
                ),
              );
        let dead = false;
        const buffer = {
          bytes,
          destroy: jest.fn(() => {
            if (dead) throw new Error('double disposal');
            dead = true;
          }),
          setSubData: jest.fn(() => {
            if (dead) throw new Error('upload after disposal');
          }),
        };
        buffers.push(buffer);
        return buffer;
      }),
    };
    const cache = {
      releaseBindings: jest.fn(),
      createProgram: jest.fn(() => ({})),
      createInputLayout: jest.fn(() => ({})),
      createRenderPipeline: jest.fn(() => {
        throw failure;
      }),
    };
    const result = make(device, cache, instanced);
    return {
      ...result,
      buffers,
      device,
      cache,
      failure,
      fail: (after: number) => (failAfter = after),
      dispose: () => {
        result.draw.destroy();
        result.draw.destroy();
        buffers.forEach((b) => expect(b.destroy).toHaveBeenCalledTimes(1));
        expect(result.draw.vertexBuffers).toEqual([]);
        expect(result.draw.indexBuffer).toBeUndefined();
      },
    };
  }

  it.each([false, true])(
    'retains the immutable quad across geometry rebuilds (instanced=%s)',
    (instanced) => {
      const t = scene(instanced);
      t.draw.createGeometry();
      const index = t.draw.indexBuffer;
      const vertex = t.draw.vertexBuffers[0];
      const indexData = t.draw.indexBufferData;
      const vertexData = t.draw.vertexBufferDatas[0];
      // Membership changes may resize instance streams, but never the base quad.
      const shape = t.draw.shapes[0];
      for (const count of [17, 2, 1]) {
        t.draw.shapes = Array.from({ length: count }, () => shape);
        t.draw.createGeometry();
        expect(t.draw.indexBuffer).toBe(index);
        expect(t.draw.vertexBuffers[0]).toBe(vertex);
        expect(t.draw.indexBufferData).toBe(indexData);
        expect(t.draw.vertexBufferDatas[0]).toBe(vertexData);
        expect(index.destroy).not.toHaveBeenCalled();
        expect(vertex.destroy).not.toHaveBeenCalled();
      }
      expect([...new Uint32Array(index.bytes.buffer)]).toEqual([
        0, 1, 2, 0, 2, 3,
      ]);
      expect([...new Float32Array(vertex.bytes.buffer)]).toEqual([
        -1, -1, 1, -1, 1, 1, -1, 1,
      ]);
      t.dispose();
      const count = t.buffers.length;
      t.draw.createGeometry();
      t.draw.submit(null, null, {}, null);
      expect(t.buffers).toHaveLength(count);
    },
  );

  it.each([false, true])(
    'rebuilds wireframe streams and restores a reusable plain quad (instanced=%s)',
    (instanced) => {
      const t = scene(instanced);
      t.draw.createGeometry();
      const plain = t.draw.vertexBuffers[0];
      t.wireframe(true);
      for (let i = 0; i < 2; i++) {
        t.draw.createGeometry();
        expect(t.draw.vertexBufferDatas[0]).toHaveLength(8);
        t.draw.generateWireframe();
        expect(t.draw.vertexBufferDatas[0]).toHaveLength(12);
        expect([...new Uint32Array(t.draw.indexBuffer.bytes.buffer)]).toEqual([
          0, 1, 2, 3, 4, 5,
        ]);
      }
      expect(plain.destroy).toHaveBeenCalledTimes(1);
      t.wireframe(false);
      t.draw.createGeometry();
      const restored = t.draw.vertexBuffers[0];
      expect(t.draw.vertexBufferDatas[0]).toHaveLength(8);
      t.draw.createGeometry();
      expect(t.draw.vertexBuffers[0]).toBe(restored);
      t.dispose();
    },
  );

  it('keeps the old barycentric buffer owned if its replacement allocation fails', () => {
    const t = scene();
    t.wireframe(true);
    t.draw.createGeometry();
    t.draw.generateWireframe();
    const previous = t.draw.barycentricBuffer;
    t.draw.createGeometry();
    t.fail(2);
    expect(() => t.draw.generateWireframe()).toThrow(t.failure);
    expect(t.draw.barycentricBuffer).toBe(previous);
    expect(previous.destroy).not.toHaveBeenCalled();
    t.dispose();
  });

  it('releases a partial pair and retries without publishing incomplete geometry', () => {
    const t = scene();
    t.fail(2);
    expect(() => t.draw.createGeometry()).toThrow(t.failure);
    expect(t.draw.indexBuffer).toBeUndefined();
    expect(t.draw.vertexBuffers[0]).toBeUndefined();
    expect(t.buffers[0].destroy).toHaveBeenCalledTimes(1);
    t.draw.createGeometry();
    t.dispose();
  });

  it('keeps the previous pair live when a wireframe replacement fails', () => {
    const t = scene();
    t.draw.createGeometry();
    const previous = [t.draw.indexBuffer, t.draw.vertexBuffers[0]];
    t.wireframe(true);
    t.fail(2);
    expect(() => t.draw.createGeometry()).toThrow(t.failure);
    expect([t.draw.indexBuffer, t.draw.vertexBuffers[0]]).toEqual(previous);
    previous.forEach((b) => expect(b.destroy).not.toHaveBeenCalled());
    t.wireframe(false);
    t.draw.createGeometry();
    previous.forEach((b) => expect(b.destroy).toHaveBeenCalledTimes(1));
    t.dispose();
  });

  it.each(['program', 'pipeline'])(
    'disposes owned geometry after %s initialization fails',
    (stage) => {
      const t = scene();
      t.draw.createGeometry();
      if (stage === 'program')
        t.cache.createProgram.mockImplementation(() => {
          throw t.failure;
        });
      expect(() => t.draw.createMaterial('', null)).toThrow(t.failure);
      expect(t.buffers).toHaveLength(stage === 'program' ? 2 : 3);
      t.dispose();
    },
  );
}
