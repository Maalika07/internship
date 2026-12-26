"use client";

import { useSyncExternalStore } from "react";

/**
 * Hydration-safe "has mounted on the client" flag.
 *
 * Implemented with useSyncExternalStore instead of the classic
 * `useState(false)` + `useEffect(() => setState(true))` pattern so it never
 * calls setState from an effect body (avoids an extra render cascade and the
 * react-hooks/set-state-in-effect warning). The server snapshot is `false` and
 * the client snapshot is `true`, so React renders the fallback markup during
 * hydration and flips to the client-only markup immediately afterwards with no
 * hydration mismatch.
 */
const emptySubscribe = () => () => {};

export function useMounted(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}
