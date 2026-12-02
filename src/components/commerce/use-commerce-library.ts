"use client";
import { useEffect, useRef, useState } from "react";
import type { LibraryResult } from "@/domain/commerce/library";
import { storeRequest } from "./store-http";
export function useCommerceLibrary(
  api: string,
  query: string,
  initial?: LibraryResult,
) {
  const seeded = useRef(initial ? { api, query, data: initial } : null);
  const [state, setState] = useState({ api, query, data: initial ?? null as LibraryResult | null });
  const data = state.api === api && state.query === query ? state.data : null;
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    if (revision === 0 && seeded.current?.api === api && seeded.current.query === query) { setState(seeded.current); setLoading(false); setError(""); return; }
    setLoading(true);
    setError("");
    const timer = setTimeout(() => {
      void storeRequest(`${api}${query ? `?${query}` : ""}`)
        .then((result) => {
          if (active) setState({ api, query, data: result });
        })
        .catch(() => {
          if (active) setError("Não foi possível atualizar as artes agora. Tente novamente em instantes.");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, query, revision]);
  return {
    data,
    loading,
    error,
    reload: () => setRevision((value) => value + 1),
  };
}
