import { Culled, type SerializedNode } from '../../packages/ecs/src';
import { createDocumentWorld } from '../helpers/ecs-document';

it('tracks viewport crossings, visibility and moved boxes across independent cameras', async () => {
  const world = await createDocumentWorld(2);
  const [api, other] = world.apis;
  const nodes: SerializedNode[] = Array.from({ length: 32 }, (_, i) => ({
    id: String(i),
    type: 'rect',
    zIndex: i,
    x: i * 50,
    y: 15,
    width: 20,
    height: 20,
  }));
  const pan = async (x: number, zoom = 1) => {
    const pending = api.setCameraView({ x, y: 0, zoom });
    await world.frame();
    await pending;
  };
  const visible = () =>
    nodes.filter((n) => !api.getEntity(n.id).has(Culled)).map((n) => n.id);
  try {
    await world.reset(api, nodes);
    await world.reset(other, nodes);
    await pan(5);
    expect(visible()).toEqual(['0', '1', '2', '3', '4']);
    await pan(505);
    expect(visible()).toEqual(['10', '11', '12', '13', '14']);
    expect(other.getEntity('0').has(Culled)).toBe(false);
    expect(other.getEntity('10').has(Culled)).toBe(true);
    await pan(505, 2);
    expect(visible()).toEqual(['10', '11', '12']);

    await world.edit(api, (editor) => {
      editor.updateNode(editor.getNodeById('11'), { visibility: 'hidden' });
      editor.updateNodes([{ ...nodes[0], x: 530 }]);
    });
    expect(visible()).toEqual(['0', '10', '12']);
    const moved = api.getEntity('0');
    expect(api.elementsFromBBox(0, 15, 20, 35)).not.toContain(moved);
    expect(
      api.elementsFromBBox(530, 15, 550, 35).filter((e) => e === moved),
    ).toHaveLength(1);
    await pan(1000);
    await pan(505, 2);
    expect(visible()).toEqual(['0', '10', '12']);
    await world.edit(api, (editor) => {
      editor.updateNode(editor.getNodeById('11'), { visibility: 'visible' });
      editor.setAppState({ cameraX: 510 });
    });
    expect(visible()).toEqual(['0', '10', '11', '12']);
    await world.edit(api, (editor) => editor.deleteNodesById(['0']));
    await world.frame();
    expect(api.elementsFromBBox(530, 15, 550, 35)).not.toContain(moved);
  } finally {
    await world.dispose();
  }
});
