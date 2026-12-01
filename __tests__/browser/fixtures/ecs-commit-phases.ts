import { API } from '../../../packages/ecs/src/API';
import { Store } from '../../../packages/ecs/src/history/Store';
import { Snapshot } from '../../../packages/ecs/src/history/Snapshot';
import { ElementsChange } from '../../../packages/ecs/src/history/ElementsChange';
import { AppStateChange } from '../../../packages/ecs/src/history/AppStateChange';
import { History } from '../../../packages/ecs/src/history/History';

type Stage = readonly [object, string, string, string?];

/** Fixture-only synchronous scopes. Capture mode determines which paths execute. */
export function ecsCommitStages(detail = false): readonly Stage[] {
  const base: Stage[] = [
    [API.prototype, 'record', 'edit.record'],
    [Store.prototype, 'commit', 'history.commit'],
    [Snapshot.prototype, 'maybeClone', 'history.snapshot'],
    [Snapshot.prototype, 'maybeCreateElementsSnapshot', 'history.elements'],
  ];
  return detail
    ? [
        ...base,
        [API.prototype, 'updateNode', 'edit.node', 'edit.apply'],
        [API.prototype, 'getNodeById', 'document.lookup', 'edit.apply'],
        [Store.prototype, 'updateSnapshot', 'history.update'],
        [Store.prototype, 'captureIncrement', 'history.capture'],
        [Snapshot.prototype, 'maybeCreateAppStateSnapshot', 'history.appState'],
        [ElementsChange, 'calculate', 'history.delta.elements'],
        [AppStateChange, 'calculate', 'history.delta.state'],
        [History.prototype, 'record', 'history.record'],
        [API.prototype, 'notifyChange', 'history.notify', 'edit.record'],
        [API.prototype, 'notifySubscribers', 'history.publish', 'edit.record'],
      ]
    : base;
}
