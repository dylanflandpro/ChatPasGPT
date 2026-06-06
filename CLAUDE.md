# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

ChatPasGPT — a self-hosted ChatGPT-style web UI that talks to any **OpenAI-compatible** LLM endpoint. The three supported provider shapes are NVIDIA NIM cloud (`build.nvidia.com`), NVIDIA NIM containers running locally on GPU, and any other OpenAI-compatible server (Ollama, vLLM, LM Studio, llama.cpp server, TGI…). All three speak the same Chat Completions dialect, so the codebase has **one** LLM client wired through `@ai-sdk/openai-compatible`.

## Commands

```bash
pnpm dev              # Next.js dev server (Turbopack)
pnpm build            # production build
pnpm start            # serve the production build

pnpm typecheck        # tsc --noEmit
pnpm lint             # eslint (Next config)
pnpm format           # prettier --write .

pnpm db:generate      # generate SQL from drizzle schema → src/db/migrations/
pnpm db:migrate       # apply pending migrations (uses tsx src/db/migrate.ts)
pnpm db:push          # push schema directly (dev only, skips migration files)
pnpm db:studio        # open Drizzle Studio UI
```

Native modules (`better-sqlite3`, `sharp`, `unrs-resolver`, `esbuild`) need to build on first install. If you see `ERR_PNPM_IGNORED_BUILDS`, run `pnpm approve-builds <name>` for each, or `pnpm approve-builds --all`.

## High-level architecture

### One concept: a "Provider"

`src/lib/llm/providers.ts` is the load-bearing abstraction. Read it first when changing anything LLM-related.

- `ProviderConfig = { id, label, baseURL, apiKey, models[] }`
- Three provider slots are declared in env: `NVIDIA_CLOUD_*`, `NVIDIA_NIM_LOCAL_*`, `OPENAI_COMPAT_*`. Each slot is **optional** — `loadProviders()` returns only the configured ones, so the app runs fine with one, two, or all three.
- Models are passed in via env CSVs (`*_MODELS`, plus `*_VISION_MODELS` to mark which support image input). No model auto-discovery — we don't list `/models` from the upstream because NIM cloud lists thousands of irrelevant entries.
- `getModel(providerId, modelId)` returns a Vercel AI SDK `LanguageModel` via `createOpenAICompatible(...).chatModel(...)`. The chat route only uses this — it never touches the raw HTTP layer.
- `publicProviders()` is the **client-safe** projection: id, label, models. Keys and base URLs never leave the server.

When you add a new provider shape that doesn't speak OpenAI dialect, this is also the right place: add a discriminated `kind` field on `ProviderConfig` and branch in `getModel`. Don't create a parallel abstraction.

### Streaming chat route — `src/app/api/chat/route.ts`

This route is the orchestrator. The flow:
1. Auth gate via `auth.api.getSession({ headers })`.
2. Validate body with zod (`providerId`, `modelId`, `messages`, optional `id`).
3. If no `id` is provided, treat as a brand-new conversation and `INSERT` a `conversation` row up-front. Otherwise verify the conversation belongs to the current user.
4. Persist the **last** user message (idempotent by message id) before streaming starts — so a refresh during streaming still shows the user's prompt.
5. `streamText({ model, messages: await convertToModelMessages(uiMessages) })` then `.toUIMessageStreamResponse(...)`.
6. In `onFinish`, persist the assistant message, bump `conversation.updated_at`, and (only on the first turn) call `generateTitle()` from `src/lib/llm/title.ts` to summarise the thread into ~4 words.

Important quirks:
- `convertToModelMessages` is **async** in AI SDK v6 — must be `await`ed.
- Messages are stored as the raw UIMessage `parts` JSON. This preserves text + file (image) parts + future reasoning/tool parts without a separate `attachment` table.
- The client (`ChatThread`) only knows the conversation id after the first send. It uses `window.history.replaceState` to swap `/` for `/c/<id>` so the URL stays bookmarkable without a route navigation that would unmount the streaming hook.

### Frontend message lifecycle

- `useChat` from `@ai-sdk/react` v3 owns the in-flight UI state.
- The transport (`DefaultChatTransport`) is rebuilt when the model selection changes — `prepareSendMessagesRequest` injects `providerId`, `modelId`, and the conversation id from a ref so the ref's latest value is always sent.
- Existing threads hydrate on the server in `app/(chat)/c/[id]/page.tsx` and pass `initialMessages` + `initialSelection` (the provider/model the conversation was created with) into `ChatThread`. The selection is **per-conversation**, not global, and is restored to localStorage only as a default for *new* chats.

### Auth & route protection

Two layers:
1. **`src/proxy.ts`** (Next 16 renamed `middleware` → `proxy`) — fast cookie-presence check via `better-auth/cookies::getSessionCookie`. No DB hit, just enforces that unauthenticated users get bounced to `/login?next=...`. Matcher excludes `/api/auth`, `/login`, `/signup`, and static assets.
2. **Per-request session lookup** in API routes (`auth.api.getSession({ headers })`) for the real identity + ownership checks. The proxy is a guardrail, not a security boundary — always re-check in the route.

The `(auth)` and `(chat)` route groups separate the two areas; `(chat)/layout.tsx` is the only place that loads the session via RSC and passes user info into the sidebar.

### Database

- SQLite via `better-sqlite3` (synchronous, single-file, WAL mode) at `./data/app.db`. The `data/` directory is gitignored and auto-created on first run.
- Drizzle ORM in `snake_case` mode. Schema lives in `src/db/schema.ts`; the client + opened SQLite handle in `src/db/client.ts`.
- Better Auth tables (`user`, `session`, `account`, `verification`) have **fixed shape** dictated by the adapter — don't rename columns or change types. App tables (`conversation`, `message`) are ours.
- Migrations are file-based under `src/db/migrations/`. The CI/prod path is `pnpm db:generate` (creates the SQL) then `pnpm db:migrate` (applies it). `pnpm db:push` is dev-only and skips the migration files.

### Env validation

`src/lib/env.ts` parses `process.env` through zod at module load and throws if required keys are missing or malformed. Everything LLM-related is *optional* — the app boots with zero providers (you just can't chat). Required keys are only `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`. See `.env.example` for the full surface.

CSV envs (`*_MODELS`, `*_VISION_MODELS`) are parsed via a chained `z.string().transform(...).pipe(z.array(z.string()))`. Add new CSV envs by reusing the `csv` schema defined in `env.ts`.

### File attachments (images & PDFs)

- The Composer's paperclip is always enabled when a model is selected. The file picker's `accept` switches based on the selected model:
  - text-only models → `application/pdf` only
  - vision-capable models (marked in `*_VISION_MODELS`) → `image/*,application/pdf`
- Files are read **client-side** as `data:` URLs (no `/api/upload` route). Hard cap at 15 MB per file, enforced in `Composer`. They land in `message.parts` as `{ type: "file", mediaType, url, filename }`.
- **PDFs never reach the LLM as PDFs.** `src/lib/llm/pdf.ts::extractPdfText` runs `unpdf` server-side and `inlinePdfsForModel()` in the chat route replaces each PDF file part with a text part: `[Attached PDF: <name> — N pages]\n\n<text>`. Truncated at 200k characters per file. Originals stay in the DB-persisted parts so the UI keeps showing the file card.
- This makes PDF support **universal** — works with any text model (NVIDIA Kimi, DeepSeek, GLM, Ollama llama3, etc.), not just multimodal ones. Vision models still receive images natively as `file` parts.
- If you ever target a provider that accepts PDFs natively (Anthropic, Gemini), short-circuit `inlinePdfsForModel` for that provider rather than always extracting.

### Markdown rendering

`MarkdownRenderer` (`src/components/chat/markdown-renderer.tsx`) is `memo`'d on the string content so streamed chunks don't re-render previously-stable subtrees. Code blocks delegate to `CodeBlock`, which calls `shiki.codeToHtml` per-block (theme follows `next-themes`). Inline `code` is detected by absence of a `language-*` className **and** no newline — keep that heuristic if you touch it.

Math support is `remark-math` + `rehype-katex`; the KaTeX CSS is imported at the bottom of `globals.css`.

## Conventions

- Strict TypeScript. Prefer named exports. Arrow functions for component bodies (BearStudio style).
- Path alias: `@/*` → `src/*`.
- Tailwind v4 with CSS variables — theming lives entirely in `globals.css` (no `tailwind.config.ts`). shadcn components are in `src/components/ui/` and are owned by us, not a dependency — edit them freely.
- Server-only modules import `"server-only"` at the top to fail loudly if they leak into a client bundle. Do this for anything that touches env secrets or the DB.
- Routes that read user data must run `auth.api.getSession` and scope queries by `userId` — never trust an id from the body without an ownership check (see `src/app/api/conversations/[id]/route.ts::requireOwner`).
- When persisting AI SDK messages, store the entire `parts` array as JSON — do not flatten to a single `content` string. The UI re-renders from `parts` and the chat route forwards them back to the model on the next turn.

## Adding new functionality

- **A new provider type that's not OpenAI-compatible**: extend `ProviderConfig` with a discriminated `kind`, branch in `getModel`, register a slot in `env.ts` + `.env.example`. The chat route stays unchanged.
- **Tool calls / function calling**: add `tools: {...}` to the `streamText({...})` call. Tool result parts will already round-trip through the DB because we persist the whole `parts` array.
- **A new UI message part kind** (e.g. reasoning panels): extend `Message` to render it; nothing else needs to change since the route forwards parts verbatim.
- **Switching DB to Postgres**: swap `drizzle-orm/better-sqlite3` for `drizzle-orm/postgres-js` in `db/client.ts` and `db/migrate.ts`, update `drizzle.config.ts` dialect, regenerate. The schema uses portable types (`text`, `integer` timestamp). Update Better Auth adapter `provider: "pg"`.
