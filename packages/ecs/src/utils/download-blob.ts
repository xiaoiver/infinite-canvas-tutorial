/** Internal browser transport; the caller retains ownership of encoded data. */
export function downloadBlob(
  link: HTMLAnchorElement,
  blob: Blob,
  fileName: string,
  urls: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'> = URL,
): void {
  const view = link.ownerDocument.defaultView;
  let url: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    if (timer !== undefined) clearTimeout(timer);
    view?.removeEventListener('pagehide', release);
    if (url !== undefined) urls.revokeObjectURL(url);
    link.remove();
  };
  try {
    url = urls.createObjectURL(blob);
    view?.addEventListener('pagehide', release, { once: true });
    link.href = url;
    link.download = fileName;
    if (link.click) link.click();
    else {
      const event = link.ownerDocument.createEvent('MouseEvents');
      event.initEvent('click', false, false);
      link.dispatchEvent(event);
    }
    link.remove();
    // Activation may synchronously retire the page. Otherwise let the browser
    // acquire the file before revoking the URL.
    if (!released) timer = setTimeout(release, 1000);
  } catch (error) {
    release();
    throw error;
  }
}
