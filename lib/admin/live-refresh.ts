/** Defer route replacement while staff are using an overlay, including contextual menus. */
export const adminInteractionSelector =
  '[data-slot="dialog-content"][data-open], [data-slot="drawer-popup"][data-open], [data-slot="sheet-content"][data-open], [role="alertdialog"][data-open], [data-slot="dropdown-menu-content"][data-open]';

// Framework-independent scheduling keeps event bursts, background tabs and
// in-progress forms from causing lost edits or overlapping route requests.
export function createLiveRefresh({
  refresh,
  blocked,
  schedule = (run, delay) => setTimeout(run, delay),
  cancel = (timer) => clearTimeout(timer),
}: {
  refresh: () => void;
  blocked: () => boolean;
  schedule?: (run: () => void, delay: number) => ReturnType<typeof setTimeout>;
  cancel?: (timer: ReturnType<typeof setTimeout>) => void;
}) {
  let dirty = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    timer = undefined;
    if (stopped || !dirty) return;
    if (blocked()) return;
    dirty = false;
    refresh();
  }
  return {
    invalidate() {
      if (stopped) return;
      dirty = true;
      if (timer === undefined) timer = schedule(flush, 150);
    },
    resume() {
      if (!stopped && dirty && timer === undefined)
        timer = schedule(flush, 150);
    },
    stop() {
      stopped = true;
      if (timer !== undefined) cancel(timer);
    },
  };
}
