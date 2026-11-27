/** A hidden Obsidian leaf may not get a size until after onLoadFile returns. */
export class VisibleMount {
  private observer?: ResizeObserver;

  cancel(): void {
    this.observer?.disconnect();
    this.observer = undefined;
  }

  run(host: HTMLElement, mount: () => void, report: (error: unknown) => void): void {
    this.cancel();
    const mountIfVisible = () => {
      const { width, height } = host.getBoundingClientRect();
      if (!host.isConnected || width <= 0 || height <= 0) return false;
      this.cancel();
      try { mount(); }
      catch (error) { report(error); }
      return true;
    };
    if (mountIfVisible()) return;
    const Observer = host.ownerDocument.defaultView?.ResizeObserver ?? ResizeObserver;
    const observer = new Observer(() => {
      if (this.observer === observer) mountIfVisible();
    });
    this.observer = observer;
    observer.observe(host);
  }
}
