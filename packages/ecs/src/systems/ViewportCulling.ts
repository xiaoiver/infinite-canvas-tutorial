import { Entity, System } from '@lastolivegames/becsy';
import Rbush from 'rbush';
import { ComputedVisibility, RBushNodeAABB, Renderable } from '../components';
import {
  AABB,
  Camera,
  Canvas,
  Children,
  ComputedBounds,
  ComputedCamera,
  Culled,
  Parent,
  RBush,
} from '../components';
import { getDescendants, getSceneRoot, isEntityAlive } from './Transform';

export class ViewportCulling extends System {
  bounds = this.query(
    (q) => q.addedOrChanged.and.removed.with(ComputedBounds).trackWrites,
  );

  cameras = this.query(
    (q) =>
      q.current.and.added.and.addedOrChanged.with(ComputedCamera).trackWrites,
  );

  visibilities = this.query(
    (q) => q.addedChangedOrRemoved.with(ComputedVisibility).trackWrites,
  );
  renderables = this.query((q) => q.added.and.removed.with(Renderable));

  /**
   * Map of camera entity id to its viewport's AABB.
   */
  #cameraViewportMap: WeakMap<Entity, AABB> = new WeakMap();
  // Keep the exact box inserted into RBush. Removing with a synthetic infinite
  // box can visit every branch for each moving node and its attached paths.
  #indexed = new WeakMap<Entity, { camera: Entity; box: RBushNodeAABB }>();

  constructor() {
    super();
    this.query(
      (q) =>
        q
          .using(Camera, Canvas, Children, Parent, Renderable)
          .read.and.using(Culled, RBush).write,
    );
  }

  remove(entity: Entity) {
    const entry = this.#indexed.get(entity);
    if (!entry) return;
    this.#indexed.delete(entity);
    if (isEntityAlive(entry.camera) && entry.camera.has(RBush))
      entry.camera.read(RBush).value.remove(entry.box);
  }

  execute() {
    const entitiesToCull: WeakMap<Entity, Set<Entity>> = new WeakMap();
    this.cameras.current.forEach((camera) => {
      entitiesToCull.set(camera, new Set());
    });

    this.cameras.added.forEach((camera) => {
      camera.add(RBush, { value: new Rbush<RBushNodeAABB>() });
    });

    this.cameras.addedOrChanged.forEach((camera) => {
      const { api } = camera.read(Camera).canvas.read(Canvas);
      const { minX, minY, maxX, maxY } = api.getViewportBounds();
      const previous = this.#cameraViewportMap.get(camera);
      const viewport = new AABB(minX, minY, maxX, maxY);
      this.#cameraViewportMap.set(camera, viewport);

      // In a stable scene only boxes that crossed a viewport boundary can
      // change membership. Visibility writes are handled separately below.
      if (
        previous &&
        !this.bounds.addedOrChanged.length &&
        !this.bounds.removed.length &&
        !this.renderables.added.length &&
        !this.renderables.removed.length
      ) {
        const tree = camera.read(RBush).value;
        const changed = entitiesToCull.get(camera);
        for (const box of tree.search(previous))
          if (!intersects(box, viewport)) changed.add(box.entity);
        for (const box of tree.search(viewport))
          if (!intersects(box, previous)) changed.add(box.entity);
      } else {
        getDescendants(camera).forEach((child) => {
          entitiesToCull.get(camera).add(child);
        });
      }
    });

    const markForCulling = (entity: Entity) =>
      entitiesToCull.get(getSceneRoot(entity))?.add(entity);
    this.visibilities.addedChangedOrRemoved.forEach(markForCulling);
    this.renderables.added.forEach(markForCulling);

    const modified: Map<Entity, Set<Entity>> = new Map();

    this.bounds.addedOrChanged.forEach((entity) => {
      // A reparent may move the box between two independent camera trees.
      this.remove(entity);
      const camera = getSceneRoot(entity);
      if (!isEntityAlive(camera) || camera === entity || !camera.has(Camera))
        return;
      if (!modified.has(camera)) modified.set(camera, new Set());
      modified.get(camera).add(entity);
      entitiesToCull.get(camera)?.add(entity);
    });

    this.bounds.removed.forEach((entity) => {
      const camera = this.#indexed.get(entity)?.camera ?? getSceneRoot(entity);
      this.remove(entity);
      if (camera !== entity) entitiesToCull.get(camera)?.add(entity);
    });

    modified.forEach((entities, camera) => {
      const rBush = camera.read(RBush).value;

      const bulk: RBushNodeAABB[] = [];
      entities.forEach((entity) => {
        const { renderWorldBounds } = entity.read(ComputedBounds);
        const rBushNodeAABB: RBushNodeAABB = {
          minX: renderWorldBounds.minX,
          minY: renderWorldBounds.minY,
          maxX: renderWorldBounds.maxX,
          maxY: renderWorldBounds.maxY,
          entity,
        };
        this.#indexed.set(entity, { camera, box: rBushNodeAABB });
        bulk.push(rBushNodeAABB);
      });
      rBush.load(bulk);
    });

    // Write culled component.
    this.cameras.current.forEach((camera) => {
      if (entitiesToCull.get(camera)?.size === 0) {
        return;
      }

      const viewport = this.getOrCreateViewport(camera);

      entitiesToCull.get(camera)?.forEach((entity) => {
        if (!entity.has(ComputedVisibility)) {
          return;
        }

        const { visible } = entity.read(ComputedVisibility);

        if (!entity.has(Renderable)) {
          return;
        }

        // Inherit visibility from parent
        const entry = this.#indexed.get(entity);
        if (
          visible &&
          entry?.camera === camera &&
          intersects(entry.box, viewport)
        ) {
          if (entity.has(Culled)) {
            entity.remove(Culled);
          }
        } else {
          if (!entity.has(Culled)) {
            entity.add(Culled);
          }
        }
      });
    });
  }

  private getOrCreateViewport(camera: Entity) {
    let viewport = this.#cameraViewportMap.get(camera);
    if (!viewport) {
      this.#cameraViewportMap.set(camera, new AABB());
      viewport = this.#cameraViewportMap.get(camera);
    }
    return viewport;
  }
}

// Match RBush's inclusive intersection, including zero-width boxes on an edge.
function intersects(a: RBushNodeAABB, b: AABB) {
  return (
    a.minX <= b.maxX && a.minY <= b.maxY && a.maxX >= b.minX && a.maxY >= b.minY
  );
}
