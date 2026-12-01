import { localized, msg, str } from '@lit/localize';
import { css, LitElement } from 'lit';
import { customElement } from 'lit/decorators.js';
import { when } from 'lit/directives/when.js';
import { consume } from '@lit/context';
import {
  AppState,
  createPasteEvent,
  parseClipboard,
  readSystemClipboard,
  svgElementsToSerializedNodes,
  isSupportedImageFileType,
  UI,
  ZIndex,
  DOMAdapter,
  MIME_TYPES,
  ExportFormat,
  isUrl,
  Pen,
  RectSerializedNode,
  GSerializedNode,
  type SerializedNode,
} from '@infinite-canvas-tutorial/ecs';
import { html, render } from '@spectrum-web-components/base';
import {
  VirtualTrigger,
  openOverlay,
  type Overlay,
} from '@spectrum-web-components/overlay';
import { v4 as uuidv4 } from 'uuid';
import { apiContext, appStateContext } from '../context';
import { ExtendedAPI } from '../API';
import { editLayer } from './layer-command';
import { clearLayerSelection } from './selection-command';
import {
  deleteLayers,
  editLayerStructure,
  layerSubtree,
  nudgeLayers,
} from './layer-structure-command';
import { extractExternalUrlMetadata } from '../utils/url';
import { measureHTML } from '../utils';
import { updateAndSelectNodes } from '../utils/common';
import { isLikelyMermaidSyntax, tryPasteMermaid } from './mermaid-paste';

const ZINDEX_OFFSET = 0.0001;

export function executeCopy(
  api: ExtendedAPI,
  appState: AppState,
  event?: ClipboardEvent,
) {
  const nodes = appState.layersSelected
    .map((selectedId) => {
      const node = api.getNodeById(selectedId);
      if (node) {
        return [node, ...api.getChildrenRecursively(node)];
      }
      return [];
    })
    .flat();

  api.copyToClipboard(nodes, event);
}

/** Cancel pending deletion with its owner; clipboard writes cannot be undone. */
export async function executeCut(
  api: ExtendedAPI,
  appState: AppState,
  event?: ClipboardEvent,
  signal?: AbortSignal,
) {
  if (signal?.aborted) return false;
  const ids = [...new Set(appState.layersSelected)].filter((id) => {
    const node = api.getNodeById(id);
    return node && !node.isDeleted && !node.locked && api.getEntity(node);
  });
  if (!ids.length) return false;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const dispose = api.onDestroy(cancel);
  try {
    const snapshot = JSON.stringify(layerSubtree(api, ids));
    // ClipboardEvent data is writable only during dispatch. Populate it before
    // awaiting; menu commands instead wait for the system clipboard to succeed.
    let copied = false;
    if (event?.clipboardData) {
      event.clipboardData.setData(MIME_TYPES.text, snapshot);
      copied = event.clipboardData.getData(MIME_TYPES.text) === snapshot;
    }
    if (!copied) await api.copyToClipboard(JSON.parse(snapshot));
    if (controller.signal.aborted) return false;
    return await editLayerStructure(
      api,
      (editor) => {
        // Do not delete newer edits or newly added descendants after a slow copy.
        if (
          controller.signal.aborted ||
          JSON.stringify(layerSubtree(editor, ids)) !== snapshot
        )
          return;
        return () => editor.deleteNodesById(ids);
      },
      controller.signal,
    );
  } catch (error) {
    if (!controller.signal.aborted) console.error(error);
    return false;
  } finally {
    signal?.removeEventListener('abort', cancel);
    dispose();
  }
}

function getMaxZIndex(api: ExtendedAPI) {
  return api
    .getNodes()
    .reduce((max, node) => Math.max(max, node.zIndex ?? 0), 0);
}

function createSVG(
  api: ExtendedAPI,
  appState: AppState,
  svg: string,
  position?: { x: number; y: number },
  signal?: AbortSignal,
) {
  // TODO: Extract semantic groups inside comments
  const doc = DOMAdapter.get()
    .getDOMParser()
    .parseFromString(svg, 'image/svg+xml');
  const $svg = doc.documentElement as unknown as SVGSVGElement;

  // This method also works, but it may lose the namespace of the SVG element.
  // const $container = document.createElement('div');
  // $container.innerHTML = string;
  // const $svg = $container.children[0] as SVGSVGElement;

  const root: GSerializedNode = {
    id: uuidv4(),
    type: 'g',
    zIndex: getMaxZIndex(api) + 1,
    x: position?.x ?? 0,
    y: position?.y ?? 0,
  };

  const nodes = svgElementsToSerializedNodes(
    Array.from($svg.children) as SVGElement[],
  );
  nodes.forEach((node) => {
    node.parentId = root.id;
    node.locked = true;
  });

  return updateAndSelectNodes(api, appState, [root, ...nodes], { signal });
}

function createText(
  api: ExtendedAPI,
  appState: AppState,
  text: string,
  position?: { x: number; y: number },
  signal?: AbortSignal,
) {
  return updateAndSelectNodes(
    api,
    appState,
    [
      {
        id: uuidv4(),
        type: 'text',
        anchorX: position?.x ?? 0,
        anchorY: position?.y ?? 0,
        content: text,
        fontSize: 16,
        fontFamily: 'system-ui',
        fills: [{ type: 'solid', value: 'black', opacity: 1 }],
        zIndex: getMaxZIndex(api) + 1,
      },
    ],
    { signal },
  );
}

function createHTML(
  api: ExtendedAPI,
  appState: AppState,
  html: string,
  position?: { x: number; y: number },
  signal?: AbortSignal,
) {
  const { width, height } = measureHTML(html);

  return updateAndSelectNodes(
    api,
    appState,
    [
      {
        id: uuidv4(),
        type: 'html',
        x: position?.x ?? 0,
        y: position?.y ?? 0,
        width,
        height,
        html,
        zIndex: getMaxZIndex(api) + 1,
      },
    ],
    { signal },
  );
}

/** Await preparation and commit once; a retired owner cancels unexecuted work. */
export async function executePaste(
  api: ExtendedAPI,
  appState: AppState,
  event?: ClipboardEvent,
  position?: { x: number; y: number },
  signal?: AbortSignal,
) {
  // FIXME: Paste text inside a textfield
  if (!document.hasFocus() || signal?.aborted) return;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  const dispose = api.onDestroy(cancel);
  try {
    if (!controller.signal.aborted)
      await pasteFromClipboard(
        api,
        appState,
        event,
        position,
        controller.signal,
      );
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    signal?.removeEventListener('abort', cancel);
    dispose();
  }
}

async function pasteFromClipboard(
  api: ExtendedAPI,
  appState: AppState,
  event: ClipboardEvent | undefined,
  position: { x: number; y: number } | undefined,
  signal: AbortSignal,
) {
  if (!event) {
    let types;
    try {
      types = await readSystemClipboard();
    } catch (error: any) {}
    if (signal.aborted) return;
    event = createPasteEvent({ types });
  }

  let canvasPosition: { x: number; y: number } | null = null;
  if (position) {
    canvasPosition = api.viewport2Canvas(api.client2Viewport(position));
  }

  // must be called in the same frame (thus before any awaits) as the paste
  // event else some browsers (FF...) will clear the clipboardData
  // (something something security)
  const file = event?.clipboardData?.files[0];
  const data = await parseClipboard(event, false);
  if (signal.aborted) return;

  if (!file) {
    if (data.html) {
      await createHTML(api, appState, data.html, canvasPosition, signal);
      // return this.addElementsFromMixedContentPaste(data.mixedContent, {
      //   isPlainPaste,
      //   sceneX,
      //   sceneY,
      // });
    } else if (data.text) {
      const string = data.text.trim();
      if (isUrl(data.text)) {
        // TODO: youtube, figma, google maps, etc.

        // Plain url, extract metadata
        await extractExternalUrlMetadata(data.text);
        // console.log(meta);

        // TODO: create bookmark asset
      } else if (string.startsWith('<svg') && string.endsWith('</svg>')) {
        await createSVG(api, appState, string, canvasPosition, signal);
      } else if (isLikelyMermaidSyntax(string)) {
        const pasted = await tryPasteMermaid(
          api,
          appState,
          string,
          canvasPosition,
          signal,
        );
        if (!pasted && !signal.aborted) {
          await createText(api, appState, data.text, canvasPosition, signal);
        }
      } else {
        // const nonEmptyLines = data.text
        // .replace(/\r?\n|\r/g, '\n')
        // .split(/\n+/)
        // .map((s) => s.trim())
        // .filter(Boolean);
        await createText(api, appState, data.text, canvasPosition, signal);
      }
    } else if (data.elements) {
      const nodes = api.cloneNodes(data.elements);

      // 仅对粘贴树中的根节点做位移与 zIndex，子节点保持相对父级的变换
      for (const node of nodes) {
        if (!node.parentId) {
          if (node.zIndex) {
            node.zIndex += ZINDEX_OFFSET;
          }

          if (canvasPosition) {
            node.x = canvasPosition.x;
            node.y = canvasPosition.y;
          } else {
            node.x = (node.x as number) + 10;
            node.y = (node.y as number) + 10;
          }
        }
      }

      await updateAndSelectNodes(api, appState, nodes, { signal });
    }
  } else if (isSupportedImageFileType(file?.type)) {
    await api.createImageFromFile(file, { position: canvasPosition, signal });
  }
}

/**
 * @see https://opensource.adobe.com/spectrum-web-components/components/imperative-api/#using-a-virtual-trigger
 */
@customElement('ic-spectrum-context-menu')
@localized()
export class ContextMenu extends LitElement {
  static styles = css`
    sp-popover {
      padding: 0;
    }

    kbd {
      font-family: var(--spectrum-alias-body-text-font-family);
      letter-spacing: 0.1em;
      white-space: nowrap;
      border: none;
      padding: none;
      padding: 0;
      line-height: normal;
    }

    h4 {
      margin: 0;
      padding: 8px;
    }
  `;

  @consume({ context: appStateContext, subscribe: true })
  appState: AppState;

  private apiValue: ExtendedAPI;

  @consume({ context: apiContext, subscribe: true })
  get api() {
    return this.apiValue;
  }
  set api(value: ExtendedAPI) {
    if (this.apiValue === value) return;
    this.releaseBinding();
    this.apiValue = value;
    this.requestUpdate();
  }

  private binding?: AbortController;
  private overlay?: Overlay;
  private overlayRequest?: object;

  private binded = false;
  private boundApi: ExtendedAPI | undefined;
  private disposeBinding: (() => void) | undefined;
  /** Cached on bind so disconnect does not read a deleted canvas entity. */
  private boundCanvas: HTMLCanvasElement | null = null;
  private lastContextMenuPosition: { x: number; y: number } | null = null;
  private lastPointerMovePosition: { x: number; y: number } | null = null;

  private handleExecuteAction = (event: CustomEvent) => {
    const api = this.api;
    const binding = this.binding;
    if (
      !binding ||
      !this.isCurrentBinding(api, binding) ||
      !this.isCurrentMenuEvent(event)
    )
      return;
    const value = (event.target as any).value;
    if (value === 'copy') {
      executeCopy(api, api.getAppState());
    } else if (value === 'paste') {
      void executePaste(
        api,
        api.getAppState(),
        undefined,
        this.lastContextMenuPosition,
        binding.signal,
      ).catch((error: unknown) => {
        if (this.isCurrentBinding(api, binding)) console.error(error);
      });
    } else if (value === 'cut') {
      void executeCut(api, api.getAppState(), undefined, binding.signal);
    } else if (value === 'bring-to-front') {
      this.executeBringToFront();
    } else if (value === 'bring-forward') {
      this.executeBringForward();
    } else if (value === 'send-backward') {
      this.executeSendBackward();
    } else if (value === 'send-to-back') {
      this.executeSendToBack();
    } else if (value === 'toggle-visibility') {
      this.executeToggleVisibility();
    } else if (value === 'toggle-lock') {
      this.executeToggleLock();
    } else if (value === 'crop') {
      this.executeCrop();
    } else if (value === 'group') {
      this.executeGroup();
    } else if (value === 'ungroup') {
      this.executeUngroup();
    }
  };

  private handleExport = (event: CustomEvent) => {
    if (
      !this.isCurrentBinding(this.api, this.binding) ||
      !this.isCurrentMenuEvent(event)
    )
      return;
    const format = (event.target as any).value as ExportFormat;
    const nodes = this.api
      .getAppState()
      .layersSelected.map((id) => this.api.getNodeById(id));

    // Should export children recursively
    const allNodes = nodes.flatMap((node) => {
      return [node, ...this.api.getChildrenRecursively(node)];
    });
    this.api.export({ format, nodes: allNodes });
  };

  private contextMenuTemplate(api: ExtendedAPI) {
    const { contextMenuVisible } = api.getAppState();
    const layersSelected = api.getAppState().layersSelected.filter((id) => {
      const node = api.getNodeById(id);
      return node && !node.isDeleted && api.getEntity(node);
    });

    // Locked element or unselected element should also be included in the context menu
    // const { x, y } = this.lastContextMenuPosition;
    // const canvasPosition = api.viewport2Canvas({ x, y });
    // const [topmost] = api.elementsFromBBox(canvasPosition.x, canvasPosition.y, canvasPosition.x, canvasPosition.y, false);

    const isSelectedEmpty = layersSelected.length === 0;
    let bringForwardDisabled = false;
    let sendBackwardDisabled = false;
    let isLocked = false;
    let isVisible = true;
    let isGrouped = false;

    if (layersSelected.length === 1) {
      const node = api.getNodeById(layersSelected[0]);
      const children = api.getSiblings(node).filter((child) => !child.has(UI));
      const maxZIndex = Math.max(
        ...children.map((child) => child.read(ZIndex).value),
      );
      const minZIndex = Math.min(
        ...children.map((child) => child.read(ZIndex).value),
      );

      if (node.zIndex === maxZIndex) {
        bringForwardDisabled = true;
      }
      if (node.zIndex === minZIndex) {
        sendBackwardDisabled = true;
      }
      isLocked = node.locked;
      isVisible = node.visibility !== 'hidden';
      isGrouped = node.type === 'g';
    }

    return html`${when(
      contextMenuVisible,
      () =>
        html`<sp-popover
          style="width:200px;"
          @change=${(event) => {
            event.target.dispatchEvent(new Event('close', { bubbles: true }));
          }}
        >
          <h4>${msg(str`Actions`)}</h4>
          <sp-menu @change=${this.handleExecuteAction}>
            <sp-menu-item ?disabled=${isSelectedEmpty} value="copy">
              <sp-icon-copy slot="icon"></sp-icon-copy>
              ${msg(str`Copy`)}
              <kbd slot="value">⌘C</kbd>
            </sp-menu-item>
            <sp-menu-item disabled value="paste">
              <sp-icon-paste slot="icon"></sp-icon-paste>
              ${msg(str`Paste`)}
              <kbd slot="value">⌘V</kbd>
            </sp-menu-item>
            <sp-menu-item ?disabled=${isSelectedEmpty} value="cut">
              <sp-icon-cut slot="icon"></sp-icon-cut>
              ${msg(str`Cut`)}
              <kbd slot="value">⌘X</kbd>
            </sp-menu-item>
            <sp-menu-divider></sp-menu-divider>
            <sp-menu-item
              ?disabled=${isSelectedEmpty}
              value="toggle-visibility"
            >
              ${when(
                isVisible,
                () =>
                  html`<sp-icon-visibility slot="icon"></sp-icon-visibility>`,
                () =>
                  html`<sp-icon-visibility-off
                    slot="icon"
                  ></sp-icon-visibility-off>`,
              )}
              ${isVisible ? msg(str`Hide layer`) : msg(str`Show layer`)}
              <kbd slot="value">⌘H</kbd>
            </sp-menu-item>
            <sp-menu-item ?disabled=${isSelectedEmpty} value="toggle-lock">
              ${when(
                isLocked,
                () =>
                  html`<sp-icon-lock-closed slot="icon"></sp-icon-lock-closed>`,
                () => html`<sp-icon-lock-open slot="icon"></sp-icon-lock-open>`,
              )}
              ${isLocked ? msg(str`Unlock layer`) : msg(str`Lock layer`)}
              <kbd slot="value">⌘L</kbd>
            </sp-menu-item>
            <sp-menu-divider></sp-menu-divider>
            <sp-menu-item
              ?disabled=${isSelectedEmpty || bringForwardDisabled}
              value="bring-to-front"
            >
              <sp-icon-layers-bring-to-front
                slot="icon"
              ></sp-icon-layers-bring-to-front>
              ${msg(str`Bring to front`)}
              <kbd slot="value">⌥⌘]</kbd>
            </sp-menu-item>
            <sp-menu-item
              ?disabled=${isSelectedEmpty || bringForwardDisabled}
              value="bring-forward"
            >
              <sp-icon-layers-forward slot="icon"></sp-icon-layers-forward>
              ${msg(str`Bring forward`)}
              <kbd slot="value">⌘]</kbd>
            </sp-menu-item>
            <sp-menu-item
              ?disabled=${isSelectedEmpty || sendBackwardDisabled}
              value="send-backward"
            >
              <sp-icon-layers-backward slot="icon"></sp-icon-layers-backward>
              ${msg(str`Send backward`)}
              <kbd slot="value">⌘[</kbd>
            </sp-menu-item>
            <sp-menu-item
              ?disabled=${isSelectedEmpty || sendBackwardDisabled}
              value="send-to-back"
            >
              <sp-icon-layers-send-to-back
                slot="icon"
              ></sp-icon-layers-send-to-back>
              ${msg(str`Send to back`)}
              <kbd slot="value">⌥⌘[</kbd>
            </sp-menu-item>
            <sp-menu-divider></sp-menu-divider>
            <sp-menu-item
              ?disabled=${isSelectedEmpty ||
              isGrouped ||
              layersSelected.length < 2}
              value="group"
            >
              <sp-icon-group slot="icon"></sp-icon-group>
              ${msg(str`Group`)}
              <kbd slot="value">⌘G</kbd>
            </sp-menu-item>
            <sp-menu-item
              ?disabled=${isSelectedEmpty || !isGrouped}
              value="ungroup"
            >
              <sp-icon-ungroup slot="icon"></sp-icon-ungroup>
              ${msg(str`Ungroup`)}
              <kbd slot="value">⌘⇧G</kbd>
            </sp-menu-item>
            <sp-menu-divider></sp-menu-divider>
            <sp-menu-item ?disabled=${isSelectedEmpty} value="crop">
              <sp-icon-crop slot="icon"></sp-icon-crop>
              ${msg(str`Crop`)}
              <kbd slot="value">⌘K</kbd>
            </sp-menu-item>
            <sp-menu-item>
              ${msg(str`Export as...`)}
              <sp-menu slot="submenu" @change=${this.handleExport}>
                <sp-menu-item
                  value=${ExportFormat.SVG}
                  ?disabled=${isSelectedEmpty}
                  >SVG</sp-menu-item
                >
                <sp-menu-item
                  value=${ExportFormat.PNG}
                  ?disabled=${isSelectedEmpty}
                  >PNG</sp-menu-item
                >
                <sp-menu-item
                  value=${ExportFormat.JPEG}
                  ?disabled=${isSelectedEmpty}
                  >JPEG</sp-menu-item
                >
                <sp-menu-item
                  value=${ExportFormat.WEBM}
                  ?disabled=${isSelectedEmpty}
                  >WebM</sp-menu-item
                >
                <sp-menu-item
                  value=${ExportFormat.GIF}
                  ?disabled=${isSelectedEmpty}
                  >GIF</sp-menu-item
                >
              </sp-menu>
            </sp-menu-item>
          </sp-menu>
        </sp-popover>`,
    )}`;
  }

  private handleContextMenu = async (event: MouseEvent) => {
    const api = this.api;
    const binding = this.binding;
    if (!binding || !this.isCurrentBinding(api, binding)) return;
    event.preventDefault();
    event.stopPropagation();
    if (!api.getAppState().contextMenuVisible) return;

    this.closeMenu();
    const request = {};
    this.overlayRequest = request;
    this.lastContextMenuPosition = { x: event.clientX, y: event.clientY };
    try {
      const viewport = api.client2Viewport(this.lastContextMenuPosition);
      const { x, y } = api.viewport2Canvas(viewport);
      const nodes = api
        .elementsFromBBox(x, y, x, y, false)
        .filter((node) => !node.has(UI));
      if (nodes.length) {
        const node = api.getNodeByEntity(nodes[0]);
        if (node) {
          api.selectNodes([node]);
          if (!this.isCurrentBinding(api, binding)) return;
          api.highlightNodes([node]);
        }
      }
      if (!this.isCurrentBinding(api, binding)) return;
      // Start the read during the originating gesture, but apply availability
      // only to the still-current overlay. Permission denial keeps Paste disabled.
      const clipboard = document.hasFocus()
        ? readSystemClipboard().then(
            (data) => Object.keys(data).length === 0,
            () => true,
          )
        : Promise.resolve(true);
      const fragment = document.createDocumentFragment();
      render(this.contextMenuTemplate(api), fragment);
      const popover = fragment.querySelector('sp-popover')!;
      const overlay = await openOverlay(popover, {
        trigger: new VirtualTrigger(event.clientX, event.clientY),
        placement: 'right-start',
        offset: 0,
        type: 'modal',
      });
      if (
        !this.isCurrentBinding(api, binding) ||
        this.overlayRequest !== request
      ) {
        this.closeOverlay(overlay);
        return;
      }
      this.overlay = overlay;
      overlay.addEventListener(
        'sp-closed',
        () => {
          if (this.overlay === overlay) {
            this.overlay = undefined;
            this.overlayRequest = undefined;
          }
        },
        { once: true },
      );
      this.renderRoot.appendChild(overlay);
      void clipboard.then((empty) => {
        if (
          this.isCurrentBinding(api, binding) &&
          this.overlayRequest === request &&
          this.overlay === overlay
        )
          popover
            .querySelector('sp-menu-item[value="paste"]')
            ?.toggleAttribute('disabled', empty);
      });
    } catch (error) {
      if (
        this.isCurrentBinding(api, binding) &&
        this.overlayRequest === request
      )
        console.error(error);
    }
  };

  private isCurrentBinding(
    api: ExtendedAPI,
    binding: AbortController | undefined,
  ) {
    return (
      !!binding &&
      this.isConnected &&
      this.api === api &&
      this.boundApi === api &&
      this.binding === binding &&
      !binding.signal.aborted
    );
  }

  private isCurrentMenuEvent(event: Event) {
    return !!this.overlay && event.composedPath().includes(this.overlay);
  }

  private closeOverlay(overlay: Overlay) {
    // Disable deferred native opening, then let connected overlays finish their
    // close lifecycle so focus traps, root listeners and body scrolling release.
    overlay.disabled = true;
    overlay.dispose();
    if (!overlay.hasUpdated) overlay.remove();
  }

  private closeMenu() {
    this.overlayRequest = undefined;
    const overlay = this.overlay;
    this.overlay = undefined;
    if (overlay) this.closeOverlay(overlay);
  }

  private handleCopy = (event: ClipboardEvent) => {
    const api = this.api;
    const binding = this.binding;
    if (
      !binding ||
      !this.isCurrentBinding(api, binding) ||
      document.activeElement !== api.element
    )
      return;
    const appState = api.getAppState();
    if (!appState.layersSelected.length) return;
    executeCopy(api, appState, event);
    event.preventDefault();
    event.stopPropagation();
  };

  private handleCut = (event: ClipboardEvent) => {
    const api = this.api;
    const binding = this.binding;
    if (
      !binding ||
      !this.isCurrentBinding(api, binding) ||
      document.activeElement !== api.element
    )
      return;
    const appState = api.getAppState();
    if (!appState.layersSelected.length) return;
    void executeCut(api, appState, event, binding.signal);
    event.preventDefault();
    event.stopPropagation();
  };

  private handlePaste = (event: ClipboardEvent) => {
    const api = this.api;
    const binding = this.binding;
    if (
      !binding ||
      !this.isCurrentBinding(api, binding) ||
      document.activeElement !== api.element
    )
      return;
    void executePaste(
      api,
      api.getAppState(),
      event,
      this.lastPointerMovePosition,
      binding.signal,
    ).catch((error: unknown) => {
      if (this.isCurrentBinding(api, binding)) console.error(error);
    });
    event.preventDefault();
    event.stopPropagation();
  };

  private handleKeyDown = (event: KeyboardEvent) => {
    if (
      !this.isCurrentBinding(this.api, this.binding) ||
      document.activeElement !== this.api.element
    ) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      void clearLayerSelection(this.api);
      return;
    }

    // bring to front ⌥⌘]
    if (event.key === ']' && event.metaKey && event.ctrlKey) {
      this.executeBringToFront();

      event.preventDefault();
      event.stopPropagation();
    } else if (event.key === '[' && event.metaKey && event.ctrlKey) {
      this.executeSendToBack();

      event.preventDefault();
      event.stopPropagation();
    } else if (event.key === ']' && event.metaKey) {
      this.executeBringForward();

      event.preventDefault();
      event.stopPropagation();
    } else if (event.key === '[' && event.metaKey) {
      this.executeSendBackward();

      event.preventDefault();
      event.stopPropagation();
    }

    const { layersSelected } = this.api.getAppState();
    if (layersSelected.length === 0) {
      return;
    }

    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)
    ) {
      event.preventDefault();
      const axis =
        event.key === 'ArrowUp' || event.key === 'ArrowDown' ? 'y' : 'x';
      const delta =
        event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -10 : 10;
      void nudgeLayers(this.api, layersSelected, axis, delta);
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      void deleteLayers(this.api, layersSelected);
    } else if (event.key === 'g' && event.metaKey && event.shiftKey) {
      this.executeUngroup();
      event.preventDefault();
      event.stopPropagation();
    } else if (event.key === 'g' && event.metaKey) {
      this.executeGroup();
      event.preventDefault();
      event.stopPropagation();
    }
  };

  private handlePointerMove = (event: PointerEvent) => {
    if (!this.isCurrentBinding(this.api, this.binding)) return;
    this.lastPointerMovePosition = { x: event.clientX, y: event.clientY };
  };

  /**
   * @see https://developer.mozilla.org/en-US/docs/Web/API/HTML_Drag_and_Drop_API/File_drag_and_drop#prevent_the_browsers_default_drag_behavior
   */
  private handleDragOver = (event: DragEvent) => {
    if (!this.isCurrentBinding(this.api, this.binding)) return;
    event.preventDefault();
  };

  /**
   * @see https://github.com/excalidraw/excalidraw/blob/master/packages/excalidraw/components/App.tsx#L10242
   */
  private handleDrop = (event: DragEvent) => {
    const api = this.api;
    const binding = this.binding;
    if (!binding || !this.isCurrentBinding(api, binding)) return;
    event.preventDefault();
    void this.drop(event, api, binding.signal).catch((error: unknown) => {
      if (this.isCurrentBinding(api, binding)) console.error(error);
    });
  };

  private async drop(event: DragEvent, api: ExtendedAPI, signal: AbortSignal) {
    const appState = api.getAppState();

    const canvasPosition = api.viewport2Canvas(
      api.client2Viewport({
        x: event.clientX,
        y: event.clientY,
      }),
    );

    // Capture protected drag data before image/SVG/Mermaid preparation awaits.
    const url = event.dataTransfer.getData('text/uri-list');
    const text = event.dataTransfer.getData('text/plain');
    const files = Array.from(event.dataTransfer.files);
    if (url) {
      try {
        await api.createImageFromFile(url, {
          position: canvasPosition,
          signal,
        });
        return;
      } catch (error) {
        if (signal.aborted) return;
        console.error(error);
      }
    }
    if (signal.aborted) return;
    if (text) {
      const trimmed = text.trim();
      if (
        isLikelyMermaidSyntax(trimmed) &&
        (await tryPasteMermaid(api, appState, trimmed, canvasPosition, signal))
      ) {
        return;
      }
      if (!signal.aborted)
        await createText(api, appState, text, canvasPosition, signal);
      return;
    }

    for (const file of files) {
      if (signal.aborted) return;
      if (isSupportedImageFileType(file.type)) {
        if (file.type === MIME_TYPES.svg) {
          const svg = await file.text();
          if (signal.aborted) return;
          await createSVG(api, appState, svg, canvasPosition, signal);
        } else {
          await api.createImageFromFile(file, {
            position: canvasPosition,
            signal,
          });
        }
      }
    }
  }

  private executeBringToFront() {
    return editLayer(
      this.api,
      this.api.getAppState().layersSelected[0],
      'bringToFront',
    );
  }

  private executeBringForward() {
    return editLayer(
      this.api,
      this.api.getAppState().layersSelected[0],
      'bringForward',
    );
  }

  private executeSendBackward() {
    return editLayer(
      this.api,
      this.api.getAppState().layersSelected[0],
      'sendBackward',
    );
  }

  private executeSendToBack() {
    return editLayer(
      this.api,
      this.api.getAppState().layersSelected[0],
      'sendToBack',
    );
  }

  private executeToggleVisibility() {
    return editLayer(
      this.api,
      this.api.getAppState().layersSelected[0],
      'toggleVisibility',
    );
  }

  private executeToggleLock() {
    return editLayer(
      this.api,
      this.api.getAppState().layersSelected[0],
      'toggleLocked',
    );
  }

  private editSelectedNodes(
    update: (api: ExtendedAPI, nodes: SerializedNode[]) => void,
  ) {
    // Keep the command bound to its original canvas and targets, while resolving
    // live nodes at the write boundary (a queued edit may have deleted them).
    const api = this.api;
    const ids = [...api.getAppState().layersSelected];
    if (ids.length === 0) return;

    void api
      .edit((editor) => {
        const nodes = ids
          .map((id) => editor.getNodeById(id))
          .filter(
            (node): node is SerializedNode =>
              !!node && !node.isDeleted && !!editor.getEntity(node),
          );
        if (nodes.length > 0) update(editor, nodes);
      })
      .catch((error: unknown) => console.error(error));
  }

  private executeCrop() {
    this.editSelectedNodes((api, children) => {
      if (children.length === 1 && children[0].clipMode) {
        api.setAppState({
          layersCropping: [children[0].id],
          penbarSelected: Pen.SELECT,
        });
        return;
      }

      const { minX, minY, maxX, maxY } = api.getBounds(children);
      if (![minX, minY, maxX, maxY].every(Number.isFinite)) return;

      const clipParent: RectSerializedNode = {
        id: uuidv4(),
        type: 'rect',
        clipMode: 'clip',
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
        zIndex: 0,
      };
      api.updateNodes([clipParent]);
      children.forEach((child) => api.reparentNode(child, clipParent));
      api.setAppState({
        layersCropping: [clipParent.id],
        penbarSelected: Pen.SELECT,
      });
    });
  }

  private executeGroup() {
    this.editSelectedNodes((api, nodes) => {
      if (nodes.length >= 2) api.group(nodes);
    });
  }

  private executeUngroup() {
    this.editSelectedNodes((api, nodes) => {
      if (nodes.length === 1 && nodes[0].type === 'g') api.ungroup(nodes[0]);
    });
  }

  private tryBindListeners() {
    if (!this.isConnected || !this.api?.element || this.boundApi === this.api) {
      return;
    }

    this.releaseBinding();
    const api = this.api;
    this.boundApi = api;
    const binding = new AbortController();
    this.binding = binding;
    this.disposeBinding = api.onDestroy(() => {
      binding.abort();
      if (this.binding === binding) this.releaseBinding();
    });
    if (binding.signal.aborted) {
      this.disposeBinding?.();
      this.disposeBinding = undefined;
      return;
    }

    const $canvas = api.getCanvasElement();
    this.boundCanvas = $canvas;
    $canvas.addEventListener('contextmenu', this.handleContextMenu);
    $canvas.addEventListener('pointermove', this.handlePointerMove);
    $canvas.addEventListener('dragover', this.handleDragOver);
    $canvas.addEventListener('drop', this.handleDrop);
    $canvas.addEventListener('paste', this.handlePaste);
    $canvas.addEventListener('copy', this.handleCopy, { passive: false });
    $canvas.addEventListener('cut', this.handleCut, { passive: false });
    $canvas.addEventListener('keydown', this.handleKeyDown);

    this.binded = true;
  }

  connectedCallback() {
    super.connectedCallback();
    this.tryBindListeners();
  }

  protected updated() {
    this.tryBindListeners();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.releaseBinding();
  }

  private releaseBinding() {
    const dispose = this.disposeBinding;
    this.disposeBinding = undefined;
    this.binding?.abort();
    this.binding = undefined;
    this.boundApi = undefined;
    this.lastContextMenuPosition = null;
    this.lastPointerMovePosition = null;
    this.closeMenu();
    dispose?.();
    const $canvas = this.boundCanvas;
    if (!$canvas || !this.binded) {
      this.boundCanvas = null;
      this.binded = false;
      return;
    }

    $canvas.removeEventListener('contextmenu', this.handleContextMenu);
    $canvas.removeEventListener('pointermove', this.handlePointerMove);
    $canvas.removeEventListener('dragover', this.handleDragOver);
    $canvas.removeEventListener('drop', this.handleDrop);
    $canvas.removeEventListener('paste', this.handlePaste);
    $canvas.removeEventListener('copy', this.handleCopy);
    $canvas.removeEventListener('cut', this.handleCut);
    $canvas.removeEventListener('keydown', this.handleKeyDown);

    this.boundCanvas = null;
    this.binded = false;
  }

  render() {
    return html``;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ic-spectrum-context-menu': ContextMenu;
  }
}
