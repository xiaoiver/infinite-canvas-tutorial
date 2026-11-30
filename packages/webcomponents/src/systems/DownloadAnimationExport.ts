import {
  AnimationExportOutput,
  Canvas,
  DOMAdapter,
  System,
  safeRemoveComponent,
} from '@infinite-canvas-tutorial/ecs';
import { ExtendedAPI } from '../API';
import { Event } from '../event';
import { downloadBlob } from '../utils/download-blob';

const defaultBaseName = 'infinite-canvas-animation';

export class DownloadAnimationExport extends System {
  private readonly outputs = this.query((q) =>
    q.added.with(AnimationExportOutput),
  );

  constructor() {
    super();
    this.query(
      (q) => q.using(Canvas).read.and.using(AnimationExportOutput).write,
    );
  }

  execute(): void {
    this.outputs.added.forEach((entity) => {
      const { blob, canvas, download, fileName } = entity.read(
        AnimationExportOutput,
      );
      if (download) {
        downloadBlob(
          DOMAdapter.get().getDocument().createElement('a'),
          blob,
          fileName || `${defaultBaseName}.bin`,
        );
      }

      const api = canvas.read(Canvas).api as ExtendedAPI;
      api.element.dispatchEvent(
        new CustomEvent(Event.SCREENSHOT_DOWNLOADED, {
          detail: {
            animationBlob: blob,
            fileName,
          },
        }),
      );
      safeRemoveComponent(entity, AnimationExportOutput);
    });
  }
}
