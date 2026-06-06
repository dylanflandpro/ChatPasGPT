"use client";

import { useEffect, useState } from "react";

import type { PublicProvider } from "@/lib/llm/providers";

type State = {
  loading: boolean;
  providers: PublicProvider[];
  error: string | null;
};

let cache: PublicProvider[] | null = null;
let inflight: Promise<PublicProvider[]> | null = null;

const fetchProviders = async (): Promise<PublicProvider[]> => {
  if (cache) return cache;
  inflight ??= fetch("/api/providers")
    .then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = (await r.json()) as { providers: PublicProvider[] };
      cache = data.providers;
      return data.providers;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
};

export const useProviders = () => {
  const [state, setState] = useState<State>({
    loading: !cache,
    providers: cache ?? [],
    error: null,
  });

  useEffect(() => {
    let active = true;
    fetchProviders()
      .then((providers) => {
        if (active) setState({ loading: false, providers, error: null });
      })
      .catch((err: unknown) => {
        if (active)
          setState({
            loading: false,
            providers: [],
            error: err instanceof Error ? err.message : "Unknown error",
          });
      });
    return () => {
      active = false;
    };
  }, []);

  return state;
};
