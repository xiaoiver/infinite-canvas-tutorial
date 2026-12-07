import type { API } from '../API';

/** Package-private mutation dependencies. A structural type is not source authority. */
export type ElementMutationAccess = Pick<
  API,
  | 'getAppState'
  | 'getNodes'
  | 'getCommands'
  | 'getNodeById'
  | 'getEntity'
  | 'getCamera'
  | 'runAtNextTick'
  | 'getNodeByEntity'
  | 'deselectNodes'
  | 'unhighlightNodes'
>;

export type PresentationAccess = Pick<
  ElementMutationAccess,
  'getAppState' | 'getNodes' | 'getCommands'
>;

export type EdgeBindingAccess = Pick<
  ElementMutationAccess,
  'getNodeById' | 'getEntity'
>;
