"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { createSupabaseBrowser } from "@/lib/supabase/browser";
import {
  createLiveRefresh,
  adminInteractionSelector,
} from "@/lib/admin/live-refresh";

type LiveState = "connecting" | "live" | "reconnecting";
const LiveContext = createContext<LiveState>("connecting");
export function useAdminLiveState() {
  return useContext(LiveContext);
}

export function AdminLiveUpdates({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [state, setState] = useState<LiveState>("connecting");
  const [pending, startTransition] = useTransition();
  const pendingRef = useRef(pending);
  const scheduler = useRef<ReturnType<typeof createLiveRefresh> | null>(null);
  useEffect(() => {
    pendingRef.current = pending;
    if (!pending) scheduler.current?.resume();
  }, [pending]);
  useEffect(() => {
    const client = createSupabaseBrowser();
    let active = true;
    let connected = false;
    const updates = createLiveRefresh({
      refresh: () => {
        // BusinessStatus owns a small independent menu read as well.
        window.dispatchEvent(new Event("churru:admin-changed"));
        startTransition(() => router.refresh());
      },
      blocked: () =>
        pendingRef.current ||
        document.visibilityState !== "visible" ||
        Boolean(document.querySelector(adminInteractionSelector)),
    });
    scheduler.current = updates;
    const channel = client
      .channel("churru:staff:updates", { config: { private: true } })
      .on("broadcast", { event: "changed" }, () => {
        // Open checkout forms must refresh availability even while route refresh
        // is deferred to protect unsaved form edits.
        window.dispatchEvent(new Event("churru:inventory-changed"));
        updates.invalidate();
      });
    // Authenticate before joining. supabase-js also propagates subsequent Auth
    // token refreshes to Realtime; no staff data is trusted from the socket.
    void client.realtime
      .setAuth()
      .then(() => {
        if (!active) return;
        channel.subscribe((status) => {
          if (!active) return;
          connected = status === "SUBSCRIBED";
          setState(connected ? "live" : "reconnecting");
          // Re-read after joining/rejoining so changes during a disconnect cannot
          // leave the screen stale. Every RPC rechecks current staff permissions.
          if (connected) updates.invalidate();
        });
      })
      .catch(() => {
        if (active) setState("reconnecting");
      });
    const visible = () => {
      if (document.visibilityState === "visible") updates.invalidate();
    };
    const online = () => updates.invalidate();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", online);
    // If a remote change arrives during a form or menu, apply it immediately on close.
    // Observe only overlay lifecycle attributes, not each rendered text update.
    const observer = new MutationObserver(() => updates.resume());
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-open"],
    });
    let ticks = 0;
    const fallback = setInterval(() => {
      ticks++;
      // Poll only as recovery: 30 seconds offline, two-minute safety backstop
      // while live. The normal update path is the private websocket broadcast.
      if (!connected || ticks % 4 === 0) updates.invalidate();
    }, 30000);
    return () => {
      active = false;
      updates.stop();
      scheduler.current = null;
      observer.disconnect();
      clearInterval(fallback);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", online);
      void client.removeChannel(channel);
    };
  }, [router]);
  // Returning to a browser-cached page must not restore a stale queue.
  useEffect(() => {
    scheduler.current?.invalidate();
  }, [path]);
  return <LiveContext value={state}>{children}</LiveContext>;
}
