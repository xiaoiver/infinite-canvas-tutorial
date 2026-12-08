import * as root from '../../packages/ecs/src';
import { API, DefaultStateManagement } from '../../packages/ecs/src/API';
import { shutdownAPIForWorldExit } from '../../packages/ecs/src/api-world-exit';

function fixture() {
  const state = new DefaultStateManagement();
  const document: root.SerializedNode[] = [
    {
      id: 'retained',
      type: 'rect',
      x: 1,
      y: 2,
      width: 3,
      height: 4,
      zIndex: 0,
    },
  ];
  state.setNodes(document);
  const api = new API(state, {} as any);
  api.record('NEVER');
  return { api, document };
}
it('retires actual API queues and scopes on World exit without bulk entity deletion or rewriting document data', async () => {
  const { api, document } = fixture();
  const update = jest.fn(),
    late = jest.fn(),
    cleanup = jest.fn();
  api.onDestroy(cleanup);
  const edit = api.edit(update);
  const view = api.setCameraView({ x: 10, y: 20, zoom: 0.5 });
  api.runAtNextTick(late);
  const destroy = jest.spyOn(api, 'destroy');
  shutdownAPIForWorldExit(api);
  shutdownAPIForWorldExit(api);
  expect(await edit).toBe(false);
  expect(await view).toBe(false);
  expect(await api.edit(update)).toBe(false);
  expect(await api.setCameraView({ x: 0, y: 0, zoom: 1 })).toBe(false);
  api.flushPendingEdits();
  api.flushPendingTasks();
  expect(update).not.toHaveBeenCalled();
  expect(late).not.toHaveBeenCalled();
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(destroy).not.toHaveBeenCalled();
  expect(api.getNodes()).toBe(document);
  expect(api.getNodesSnapshot()).toEqual(document);
  expect('shutdownAPIForWorldExit' in root).toBe(false);
  expect('registerAPIWorldExit' in root).toBe(false);
});
it('preserves public destroy behavior and makes the subsequent World hook inert', async () => {
  const { api } = fixture();
  const cleanup = jest.fn();
  api.onDestroy(cleanup);
  const pending = api.edit(() => {});
  api.destroy();
  shutdownAPIForWorldExit(api);
  expect(await pending).toBe(false);
  expect(api.getNodes()).toEqual([]);
  expect(cleanup).toHaveBeenCalledTimes(1);
});
it('keeps shutdown local to the owning instance and preserves cleanup errors after cancelling work', async () => {
  const { api } = fixture(),
    peer = fixture().api;
  const original = new Error('cleanup failed');
  const cleanup = jest.fn(() => {
    throw original;
  });
  api.onDestroy(cleanup);
  const pending = api.edit(() => {});
  const peerUpdate = jest.fn();
  const peerPending = peer.edit(peerUpdate);
  let failure: unknown;
  try {
    shutdownAPIForWorldExit(api);
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(AggregateError);
  expect((failure as AggregateError).errors).toEqual([original]);
  expect(await pending).toBe(false);
  expect(() => shutdownAPIForWorldExit(api)).not.toThrow();
  expect(cleanup).toHaveBeenCalledTimes(1);
  peer.flushPendingEdits();
  expect(await peerPending).toBe(true);
  expect(peerUpdate).toHaveBeenCalledTimes(1);
  peer.destroy();
});
