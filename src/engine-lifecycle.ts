interface EngineForDisposal {
  renderer: {
    renderTimer?: ReturnType<typeof setTimeout>;
    emitNodeActiveEventTimer?: ReturnType<typeof setTimeout>;
    isRendering: boolean;
    hasWaitRendering: boolean;
    renderCallbackList: Array<() => void>;
  };
  on(event: string, callback: () => void): void;
  off(event: string, callback: () => void): void;
  destroy(): void;
}

/** The engine does not cancel queued renders in its own destroy method. */
export function disposeEngine(engine: EngineForDisposal, report: (error: unknown) => void): void {
  const renderer = engine.renderer;
  let finished = false;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const cancelPending = () => {
    clearTimeout(renderer.renderTimer);
    clearTimeout(renderer.emitNodeActiveEventTimer);
    renderer.hasWaitRendering = false;
    renderer.renderCallbackList = [];
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(watchdog);
    engine.off('node_tree_render_end', finish);
    cancelPending();
    try { engine.destroy(); }
    catch (error) { report(error); }
    finally { cancelPending(); }
  };
  cancelPending();
  if (renderer.isRendering) {
    // The view is already detached. Keep its engine alive only until the
    // in-flight layout completes; do not clear el while that layout uses it.
    engine.on('node_tree_render_end', finish);
    // An upstream rendering error may prevent the end event. This is only a
    // bounded cleanup fallback, not a delay on the normal destruction path.
    watchdog = setTimeout(finish, 30_000);
  } else finish();
}
