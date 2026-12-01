interface ListenerProbe {
  counts(target: EventTarget): Record<string, number>;
}
declare global {
  interface Window {
    menuListenerProbe: ListenerProbe;
  }
}
export function installMenuProbe() {
  const types = [
    'contextmenu',
    'pointermove',
    'dragover',
    'drop',
    'paste',
    'copy',
    'cut',
    'keydown',
    'cancel',
    'focusin',
    'mousedown',
    'touchstart',
    'click',
    'resize',
    'scroll',
    'pointerup',
  ];
  type Entry = {
    callback: EventListenerOrEventListenerObject;
    cleanup(): void;
  };
  const listeners = new WeakMap<
    EventTarget,
    Map<string, Map<EventListenerOrEventListenerObject, Entry>>
  >();
  const add = EventTarget.prototype.addEventListener,
    remove = EventTarget.prototype.removeEventListener;
  // Delegate native subscriptions, preserving capture identity and automatic
  // once/signal removal. No event dispatch, overlay or renderer is substituted.
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    if (
      !(
        this instanceof HTMLCanvasElement ||
        this instanceof ShadowRoot ||
        this === document ||
        this === window
      ) ||
      !types.includes(type) ||
      !listener
    )
      return add.call(this, type, listener, options);
    const capture = typeof options === 'boolean' ? options : !!options?.capture;
    const key = `${type}:${capture}`;
    const byType = listeners.get(this) ?? new Map();
    const entries =
      byType.get(key) ?? new Map<EventListenerOrEventListenerObject, Entry>();
    const existing = entries.get(listener);
    if (existing) return add.call(this, type, existing.callback, options);
    const signal = typeof options === 'object' ? options.signal : undefined;
    if (signal?.aborted) return add.call(this, type, listener, options);
    const cleanup = () => {
      entries.delete(listener);
      if (signal) remove.call(signal, 'abort', cleanup);
    };
    const callback =
      typeof options === 'object' && options.once
        ? function (this: EventTarget, event: Event) {
            cleanup();
            if (typeof listener === 'function') listener.call(this, event);
            else listener.handleEvent(event);
          }
        : listener;
    add.call(this, type, callback, options);
    entries.set(listener, { callback, cleanup });
    byType.set(key, entries);
    listeners.set(this, byType);
    if (signal) add.call(signal, 'abort', cleanup, { once: true });
  } as typeof add;
  EventTarget.prototype.removeEventListener = function (
    type,
    listener,
    options,
  ) {
    const capture = typeof options === 'boolean' ? options : !!options?.capture;
    const entry =
      listener && listeners.get(this)?.get(`${type}:${capture}`)?.get(listener);
    remove.call(this, type, entry ? entry.callback : listener, options);
    if (entry) entry.cleanup();
  } as typeof remove;
  window.menuListenerProbe = {
    counts: (target) =>
      Object.fromEntries(
        (target instanceof HTMLCanvasElement ? types.slice(0, 8) : types).map(
          (type) => [
            type,
            (listeners.get(target)?.get(`${type}:true`)?.size ?? 0) +
              (listeners.get(target)?.get(`${type}:false`)?.size ?? 0),
          ],
        ),
      ),
  };
}
