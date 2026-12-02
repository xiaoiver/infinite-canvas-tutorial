export type DragInput = {
  isTrusted: boolean;
  pointerId: number;
  clientX: number;
  clientY: number;
  buttons: number;
};
export type DragOrigin = {
  position: { x: number; y: number };
  camera: { x: number; y: number; zoom: number };
  input: DragInput;
};
export type DragPose = {
  x: number;
  y: number;
  cameraX: number;
  cameraY: number;
  zoom: number;
};
export function validateDragPose(pose: DragPose) {
  if (
    ![pose.x, pose.y, pose.cameraX, pose.cameraY, pose.zoom].every(
      Number.isFinite,
    ) ||
    pose.zoom <= 0
  )
    throw new Error('Invalid completed drag pose');
}
/** Independent of application state: use actual trusted pointer coordinates. */
export function completedDragTarget(
  origin: DragOrigin,
  input: DragInput,
): DragPose {
  if (!origin.input.isTrusted || !input.isTrusted)
    throw new Error('Trusted drag input required');
  if (
    origin.input.pointerId !== input.pointerId ||
    origin.input.buttons !== 1 ||
    input.buttons !== 1
  )
    throw new Error('Drag pointer or buttons changed');
  const result = {
    x: Math.fround(
      origin.position.x +
        (input.clientX - origin.input.clientX) / origin.camera.zoom,
    ),
    y: Math.fround(
      origin.position.y +
        (input.clientY - origin.input.clientY) / origin.camera.zoom,
    ),
    cameraX: Math.fround(origin.camera.x),
    cameraY: Math.fround(origin.camera.y),
    zoom: origin.camera.zoom,
  };
  validateDragPose(result);
  return result;
}
export function sameDragPose(a: DragPose, b: DragPose) {
  return (
    Math.abs(a.x - b.x) <= 1e-3 &&
    Math.abs(a.y - b.y) <= 1e-3 &&
    Math.abs(a.cameraX - b.cameraX) <= 1e-4 &&
    Math.abs(a.cameraY - b.cameraY) <= 1e-4 &&
    Math.abs(a.zoom - b.zoom) <= 1e-6 * Math.max(1, Math.abs(b.zoom))
  );
}
