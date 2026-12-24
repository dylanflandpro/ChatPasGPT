# ChatPasGPT

A self-hosted chat app for any OpenAI-compatible model: Ollama on your own machine, vLLM, LM Studio, or NVIDIA NIM in the cloud or on a local GPU.

![A question about a PDF, answered with a table by a local model](docs/chat.png)

## What it does

- Streams answers, with a stop button
- Reads PDFs with any model, and images with vision models
- Renders Markdown, tables, highlighted code and math
- Lets you pick the provider and the model, and remembers the choice for each conversation
- Keeps conversations in a local SQLite file, separate for each account

## Design choices

- **The server owns the history.** The conversation sent to the model is rebuilt from the database, not from what the browser sends. A client can't forge an earlier assistant message.
- **PDFs become text on the server.** The text is extracted with `unpdf` and capped at 200,000 characters per file, so any text model can use it. Only `data:` URLs are accepted: the server never fetches an address given by the client.
- **One abstraction for every provider.** Ollama, vLLM and NIM all speak the same Chat Completions dialect, so a provider is a base URL, a key and a list of models. API keys and base URLs never reach the browser.
- **The question is saved before the answer starts.** If you refresh the page mid-answer, it's still there.

The code to read first is [`src/lib/llm/providers.ts`](src/lib/llm/providers.ts), then [`src/app/api/chat/route.ts`](src/app/api/chat/route.ts).

## Stack

Next.js 16, React 19, TypeScript, Vercel AI SDK, Better Auth, Drizzle with SQLite, Zod, Tailwind CSS and shadcn/ui.

## Run it locally

You need Node.js, pnpm and at least one model. This example uses [Ollama](https://ollama.com):

```bash
ollama pull qwen3.5:4b
pnpm install
```

Create a `.env` file:

```bash
BETTER_AUTH_SECRET=   # paste the output of: openssl rand -base64 32
BETTER_AUTH_URL=http://localhost:3000

OPENAI_COMPAT_BASE_URL=http://localhost:11434/v1
OPENAI_COMPAT_LABEL=Ollama (local)
OPENAI_COMPAT_MODELS=qwen3.5:4b
OPENAI_COMPAT_VISION_MODELS=qwen3.5:4b
```

Then create the database and start the app:

```bash
pnpm db:migrate
pnpm dev
```

Open http://localhost:3000 and create an account. It stays on your machine.

[`.env.example`](.env.example) lists every setting, including the NVIDIA ones. You can configure up to three providers at once.

## Known limits

- Scanned PDFs don't work: the text is extracted, there is no OCR.
- With models that think before they answer, a conversation can keep the title "New chat": the 24 tokens allowed for the title go to the thinking.
- There are no automated tests yet.
