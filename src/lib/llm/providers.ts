import "server-only";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";

import { env } from "@/lib/env";

export type ModelInfo = {
  id: string;
  label: string;
  vision: boolean;
};

export type ProviderConfig = {
  id: ProviderId;
  label: string;
  baseURL: string;
  apiKey: string;
  models: ModelInfo[];
};

export const PROVIDER_IDS = ["nvidia-cloud", "nvidia-nim-local", "openai-compat"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

const buildModels = (
  ids: string[] | undefined,
  visionIds: string[] | undefined,
): ModelInfo[] => {
  const visionSet = new Set(visionIds ?? []);
  // Union: any id from MODELS or VISION_MODELS is selectable.
  // Vision flag is set whenever the id appears in VISION_MODELS.
  const ordered = [
    ...(ids ?? []),
    ...(visionIds ?? []).filter((id) => !(ids ?? []).includes(id)),
  ];
  return ordered.map((id) => ({ id, label: id, vision: visionSet.has(id) }));
};

let cached: ProviderConfig[] | null = null;

export const loadProviders = (): ProviderConfig[] => {
  if (cached) return cached;

  const providers: ProviderConfig[] = [];

  const hasAny = (...lists: (string[] | undefined)[]) =>
    lists.some((l) => l && l.length > 0);

  if (
    env.NVIDIA_CLOUD_API_KEY &&
    hasAny(env.NVIDIA_CLOUD_MODELS, env.NVIDIA_CLOUD_VISION_MODELS)
  ) {
    providers.push({
      id: "nvidia-cloud",
      label: "NVIDIA NIM (cloud)",
      baseURL: env.NVIDIA_CLOUD_BASE_URL,
      apiKey: env.NVIDIA_CLOUD_API_KEY,
      models: buildModels(
        env.NVIDIA_CLOUD_MODELS,
        env.NVIDIA_CLOUD_VISION_MODELS,
      ),
    });
  }

  if (
    env.NVIDIA_NIM_LOCAL_BASE_URL &&
    hasAny(env.NVIDIA_NIM_LOCAL_MODELS, env.NVIDIA_NIM_LOCAL_VISION_MODELS)
  ) {
    providers.push({
      id: "nvidia-nim-local",
      label: "NVIDIA NIM (local)",
      baseURL: env.NVIDIA_NIM_LOCAL_BASE_URL,
      apiKey: env.NVIDIA_NIM_LOCAL_API_KEY,
      models: buildModels(
        env.NVIDIA_NIM_LOCAL_MODELS,
        env.NVIDIA_NIM_LOCAL_VISION_MODELS,
      ),
    });
  }

  if (
    env.OPENAI_COMPAT_BASE_URL &&
    hasAny(env.OPENAI_COMPAT_MODELS, env.OPENAI_COMPAT_VISION_MODELS)
  ) {
    providers.push({
      id: "openai-compat",
      label: env.OPENAI_COMPAT_LABEL,
      baseURL: env.OPENAI_COMPAT_BASE_URL,
      apiKey: env.OPENAI_COMPAT_API_KEY,
      models: buildModels(
        env.OPENAI_COMPAT_MODELS,
        env.OPENAI_COMPAT_VISION_MODELS,
      ),
    });
  }

  cached = providers;
  return providers;
};

export type PublicProvider = {
  id: ProviderId;
  label: string;
  models: ModelInfo[];
};

export const publicProviders = (): PublicProvider[] =>
  loadProviders().map(({ id, label, models }) => ({ id, label, models }));

const findProvider = (providerId: string): ProviderConfig => {
  const p = loadProviders().find((p) => p.id === providerId);
  if (!p) throw new Error(`Unknown provider: ${providerId}`);
  return p;
};

export const getModel = (
  providerId: string,
  modelId: string,
): LanguageModel => {
  const p = findProvider(providerId);
  if (!p.models.some((m) => m.id === modelId)) {
    throw new Error(`Model ${modelId} not configured for provider ${p.id}`);
  }
  return createOpenAICompatible({
    name: p.id,
    baseURL: p.baseURL,
    apiKey: p.apiKey,
  }).chatModel(modelId);
};

export const isVisionModel = (providerId: string, modelId: string): boolean =>
  Boolean(
    findProvider(providerId).models.find((m) => m.id === modelId)?.vision,
  );
