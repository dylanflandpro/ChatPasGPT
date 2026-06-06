"use client";

import { useMemo } from "react";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProviders } from "@/hooks/use-providers";

export type ModelSelection = { providerId: string; modelId: string };

type Props = {
  value: ModelSelection | null;
  onChange: (selection: ModelSelection) => void;
};

export const ProviderModelPicker = ({ value, onChange }: Props) => {
  const { providers, loading } = useProviders();

  const combinedValue = value ? `${value.providerId}::${value.modelId}` : "";

  const options = useMemo(
    () =>
      providers.flatMap((p) =>
        p.models.map((m) => ({
          key: `${p.id}::${m.id}`,
          providerId: p.id,
          providerLabel: p.label,
          modelId: m.id,
          modelLabel: m.label,
          vision: m.vision,
        })),
      ),
    [providers],
  );

  return (
    <Select
      value={combinedValue}
      onValueChange={(v) => {
        const [providerId, modelId] = v.split("::");
        onChange({ providerId, modelId });
      }}
    >
      <SelectTrigger className="h-8 w-[260px] text-sm" disabled={loading}>
        <SelectValue
          placeholder={loading ? "Loading providers…" : "Select a model"}
        />
      </SelectTrigger>
      <SelectContent>
        {providers.map((p) => (
          <SelectGroup key={p.id}>
            <SelectLabel>{p.label}</SelectLabel>
            {p.models.map((m) => (
              <SelectItem key={`${p.id}::${m.id}`} value={`${p.id}::${m.id}`}>
                <span className="font-mono text-xs">{m.id}</span>
                {m.vision && (
                  <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] uppercase text-primary">
                    vision
                  </span>
                )}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
        {!loading && options.length === 0 && (
          <div className="px-2 py-4 text-center text-sm text-muted-foreground">
            No providers configured. See <code>.env.example</code>.
          </div>
        )}
      </SelectContent>
    </Select>
  );
};
