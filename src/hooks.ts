import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { Catalogue } from "./types";

const CACHE_KEY = "medistore.catalogue.v1";
const CACHE_TTL_MS = 5 * 60 * 1000;

function readCachedCatalogue(): Catalogue | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Catalogue;
    if (!parsed.cachedAt) return null;
    if (Date.now() - Date.parse(parsed.cachedAt) > CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function useCatalogue() {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(() => readCachedCatalogue());
  const [loading, setLoading] = useState(() => !readCachedCatalogue());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadInitial() {
      // Yield before touching state so the effect does not cause a synchronous
      // render cascade; state updates happen in async callbacks.
      await Promise.resolve();
      if (cancelled) return;
      const cached = readCachedCatalogue();
      if (cached) {
        setCatalogue(cached);
        setLoading(false);
        return;
      }
      try {
        const fresh = await api.get<Catalogue>("/catalogue");
        if (cancelled) return;
        setCatalogue(fresh);
        localStorage.setItem(CACHE_KEY, JSON.stringify(fresh));
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "Could not load catalogue");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  const reload = useCallback(async (force = false) => {
    if (!force) {
      const cached = readCachedCatalogue();
      if (cached) {
        setCatalogue(cached);
        setLoading(false);
        return cached;
      }
    }
    setLoading(true);
    setError(null);
    try {
      const fresh = await api.get<Catalogue>("/catalogue");
      setCatalogue(fresh);
      localStorage.setItem(CACHE_KEY, JSON.stringify(fresh));
      return fresh;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load catalogue");
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  return { catalogue, loading, error, reload };
}

export function invalidateCatalogue(): void {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // localStorage can be unavailable in private modes; the in-memory fetch still works.
  }
}

export function useHashRoute(fallback = "dashboard") {
  const read = () => window.location.hash.replace(/^#\/?/, "") || fallback;
  const [route, setRoute] = useState(read);

  useEffect(() => {
    const onChange = () => setRoute(read());
    window.addEventListener("hashchange", onChange);
    if (!window.location.hash) window.location.hash = `#/${fallback}`;
    return () => window.removeEventListener("hashchange", onChange);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallback]);

  const navigate = useCallback((next: string) => {
    window.location.hash = `#/${next}`;
  }, []);

  return { route, navigate };
}

export function useFetch<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [nonce, setNonce] = useState(0);
  const waiting = useRef<Array<(value: Date | null) => void>>([]);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      // Yield before touching state so the effect cannot cause a render cascade.
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      setError(null);
      let finished: Date | null = null;
      try {
        const result = await api.get<T>(path);
        if (!cancelled) {
          const now = new Date();
          setData(result);
          setUpdatedAt(now);
          finished = now;
        }
      } catch (caught: unknown) {
        if (!cancelled) {
          setError(
            caught instanceof ApiError
              ? caught.message
              : caught instanceof Error
                ? caught.message
                : "Could not load data"
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          // Resolve every caller awaiting this refresh with its update time,
          // or null when the request failed.
          for (const resolve of waiting.current.splice(0)) resolve(finished);
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [path, nonce]);

  /** Reloads and resolves with the update time, or null when it failed. */
  const reload = useCallback(
    () =>
      new Promise<Date | null>((resolve) => {
        waiting.current.push(resolve);
        setNonce((value) => value + 1);
      }),
    []
  );
  return { data, loading, error, reload, setData, updatedAt };
}
