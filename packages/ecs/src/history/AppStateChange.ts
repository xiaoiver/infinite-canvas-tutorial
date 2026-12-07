/**
 * Borrow from https://github.com/excalidraw/excalidraw/blob/master/packages/excalidraw/change.ts#L399
 */

import { AppState } from '../context';
import { API } from '../API';
import { documentValueEqual } from '../document';
import { Change } from './Change';
import { Delta } from './Delta';
import { SceneElementsMap } from './ElementsChange';
import { observeAppState, ObservedAppState } from './ObservedAppState';

export class AppStateChange implements Change<AppState> {
  private constructor(
    private readonly delta: Delta<ObservedAppState>,
    private readonly api: API,
  ) {}

  static empty() {
    return new AppStateChange(Delta.create({}, {}), undefined);
  }

  static calculate<T extends ObservedAppState>(
    prevAppState: T,
    nextAppState: T,
    api: API,
  ): AppStateChange {
    const delta = Delta.calculate(
      observeAppState(prevAppState),
      observeAppState(nextAppState),
      undefined,
      // AppStateChange.postProcess,
    );

    return new AppStateChange(delta, api);
  }

  inverse(): AppStateChange {
    const inversedDelta = Delta.create(this.delta.inserted, this.delta.deleted);
    return new AppStateChange(inversedDelta, this.api);
  }

  applyTo(
    appState: AppState,
    nextElements: SceneElementsMap,
  ): [AppState, boolean] {
    const directlyApplicablePartial = { ...this.delta.inserted };
    if (Object.hasOwn(directlyApplicablePartial, 'variables')) {
      // Restored definitions become mutable live state. Keep their nested
      // values detached from the entry retained for later undo/redo.
      directlyApplicablePartial.variables = structuredClone(
        directlyApplicablePartial.variables,
      );
    }

    const nextAppState = {
      ...appState,
      ...directlyApplicablePartial,
    };

    const constainsVisibleChanges = this.filterInvisibleChanges(
      appState,
      nextAppState,
      nextElements,
    );

    if (this.api) {
      this.api.setAppState(nextAppState, {
        recordDesignVariableUndo: false,
        replaceVariables: true,
      });

      // reselect or rehighlight nodes
      const {
        layersHighlighted: prevLayersHighlighted,
        layersSelected: prevLayersSelected,
      } = appState;
      const { layersHighlighted, layersSelected } = nextAppState;

      // 只对 layersSelected 的差异做最小选中/取消选中
      const prevSet = new Set(prevLayersSelected);
      const nextSet = new Set(layersSelected);
      const toDeselect = prevLayersSelected.filter((id) => !nextSet.has(id));
      const toSelect = layersSelected.filter((id) => !prevSet.has(id));
      if (toDeselect.length > 0) {
        this.api.deselectNodes(
          toDeselect
            .map((id) => this.api.getNodeById(id))
            .filter((node) => node !== undefined),
        );
      }
      if (toSelect.length > 0) {
        this.api.selectNodes(
          toSelect
            .map((id) => this.api.getNodeById(id))
            .filter((node) => node !== undefined),
          // The unchanged portion of the restored selection is already selected.
          // Replacing it here removes those ECS components on additive redo.
          true,
          false,
        );
      }

      // 只对 layersHighlighted 的差异做最小高亮/取消高亮
      const prevHighlightSet = new Set(prevLayersHighlighted);
      const nextHighlightSet = new Set(layersHighlighted);
      const toUnhighlight = prevLayersHighlighted.filter(
        (id) => !nextHighlightSet.has(id),
      );
      const toHighlight = layersHighlighted.filter(
        (id) => !prevHighlightSet.has(id),
      );
      if (toUnhighlight.length > 0) {
        this.api.unhighlightNodes(
          toUnhighlight
            .map((id) => this.api.getNodeById(id))
            .filter((node) => node !== undefined),
        );
      }
      if (toHighlight.length > 0) {
        this.api.highlightNodes(
          toHighlight
            .map((id) => this.api.getNodeById(id))
            .filter((node) => node !== undefined),
          false,
          false,
        );
      }
    }

    return [nextAppState, constainsVisibleChanges];
  }

  /**
   * Mutates `nextAppState` be filtering out state related to deleted elements.
   *
   * @returns `true` if a visible change is found, `false` otherwise.
   */
  private filterInvisibleChanges(
    prevAppState: AppState,
    nextAppState: AppState,
    nextElements: SceneElementsMap,
  ): boolean {
    nextAppState.layersSelected = nextAppState.layersSelected.filter(
      (id) => nextElements.has(id) && !nextElements.get(id).isDeleted,
    );
    return (
      prevAppState.filter !== nextAppState.filter ||
      !documentValueEqual(prevAppState.variables, nextAppState.variables) ||
      prevAppState.layersSelected.length !==
        nextAppState.layersSelected.length ||
      prevAppState.layersSelected.some(
        (id, index) => id !== nextAppState.layersSelected[index],
      )
    );
  }

  isEmpty(): boolean {
    return Delta.isEmpty(this.delta);
  }
}
