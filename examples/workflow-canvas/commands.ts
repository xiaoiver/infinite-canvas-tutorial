import {
  type API,
  type SerializedNode,
  Renderable,
} from '@infinite-canvas-tutorial/ecs';

/** First-party Workflow writes only. This is not an ownership certificate. */
export function createWorkflowCommands(api: API) {
  let retired = false;
  api.onDestroy(() => {
    retired = true;
  });
  const enqueue = (apply: (editor: API) => void) =>
    retired ? Promise.resolve(false) : api.edit(apply, { capture: 'NEVER' });
  const update = (editor: API, nodes: SerializedNode[]) => {
    editor.updateNodes(nodes);
    for (const node of nodes)
      if (
        (node.type === 'path' && node.id.startsWith('edge-')) ||
        (node.type === 'rect' && node.id.startsWith('node-'))
      ) {
        // Rendering hints never enter serialized records or history.
        editor.getEntity(node.id).write(Renderable).batchable = true;
      }
  };
  return {
    update(nodes: SerializedNode[]) {
      if (retired) return Promise.resolve(false);
      // Detach before waiting: callers can keep and mutate their packets.
      const received = structuredClone(nodes);
      return enqueue((editor) => update(editor, received));
    },
    refresh(read: () => SerializedNode[]) {
      // First-party factories read current UI positions at execution, receive no
      // API capability, and cannot lend their result to the document afterwards.
      return enqueue((editor) => update(editor, structuredClone(read())));
    },
    remove(ids: string[]) {
      if (retired) return Promise.resolve(false);
      const received = ids.slice();
      return enqueue((editor) => editor.deleteNodesById(received));
    },
    state(state: Parameters<API['setAppState']>[0]) {
      if (retired) return Promise.resolve(false);
      const received = structuredClone(state);
      return enqueue((editor) => editor.setAppState(received));
    },
    resize(width: number, height: number) {
      return enqueue((editor) => editor.resizeCanvas(width, height));
    },
  };
}
