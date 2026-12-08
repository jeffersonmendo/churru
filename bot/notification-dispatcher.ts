import { deliverNotifications, type Sender } from "./notifications";
import type { Backend } from "./types";

export interface DispatcherOptions {
  backend: Backend;
  send: Sender;
  appUrl: string;
  now?: () => number;
  maxNotifications?: number;
  maxDurationMs?: number;
  pollMs?: number;
  onError?: () => void;
}

/** Shared by Next startup, post-commit actions and scheduled HTTP invocations.
 * Process-local coalescing saves work; database leases remain authoritative
 * across HMR, server instances and overlapping scheduled requests.
 */
export function createNotificationDispatcher(options: DispatcherOptions) {
  const now = options.now ?? Date.now;
  let active: Promise<number> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let requested = false;

  function flush(): Promise<number> {
    if (active) {
      requested = true;
      return active;
    }
    active = (async () => {
      const until = now() + (options.maxDurationMs ?? 20_000);
      let count = 0;
      do {
        requested = false;
        while (
          now() < until &&
          count < (options.maxNotifications ?? 20)
        ) {
          const handled = await deliverNotifications(
            options.backend,
            options.send,
            options.appUrl,
          );
          if (!handled) break;
          count += handled;
        }
      } while (
        requested && now() < until && count < (options.maxNotifications ?? 20)
      );
      return count;
    })().finally(() => {
      active = undefined;
    });
    return active;
  }

  async function tick() {
    try {
      await flush();
    } catch {
      options.onError?.();
    } finally {
      if (running) {
        timer = setTimeout(tick, options.pollMs ?? 3000);
        timer.unref();
      }
    }
  }

  return {
    flush,
    start() {
      if (running) return;
      running = true;
      void tick();
    },
    async stop() {
      running = false;
      clearTimeout(timer);
      await active?.catch(() => {});
    },
  };
}

export type NotificationDispatcher = ReturnType<
  typeof createNotificationDispatcher
>;
