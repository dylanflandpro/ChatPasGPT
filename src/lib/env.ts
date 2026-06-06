import { z } from "zod";

const csv = z
  .string()
  .transform((s) =>
    s
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string()).min(1));

const baseSchema = z.object({
  DATABASE_URL: z.string().min(1).default("file:./data/app.db"),
  BETTER_AUTH_SECRET: z.string().min(16),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),

  MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(8192),

  NVIDIA_CLOUD_API_KEY: z.string().startsWith("nvapi-").optional(),
  NVIDIA_CLOUD_BASE_URL: z
    .string()
    .url()
    .default("https://integrate.api.nvidia.com/v1"),
  NVIDIA_CLOUD_MODELS: csv.optional(),
  NVIDIA_CLOUD_VISION_MODELS: csv.optional(),

  NVIDIA_NIM_LOCAL_BASE_URL: z.string().url().optional(),
  NVIDIA_NIM_LOCAL_API_KEY: z.string().default("not-needed"),
  NVIDIA_NIM_LOCAL_MODELS: csv.optional(),
  NVIDIA_NIM_LOCAL_VISION_MODELS: csv.optional(),

  OPENAI_COMPAT_BASE_URL: z.string().url().optional(),
  OPENAI_COMPAT_API_KEY: z.string().default("not-needed"),
  OPENAI_COMPAT_LABEL: z.string().default("OpenAI-compatible"),
  OPENAI_COMPAT_MODELS: csv.optional(),
  OPENAI_COMPAT_VISION_MODELS: csv.optional(),
});

const parsed = baseSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    "❌ Invalid environment variables:",
    z.flattenError(parsed.error).fieldErrors,
  );
  throw new Error("Invalid environment variables — see logs above");
}

export const env = parsed.data;
