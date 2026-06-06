import { NextResponse } from "next/server";
import {
  convertToModelMessages,
  streamText,
  type UIMessage,
} from "ai";
import { asc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";

import { db, schema } from "@/db/client";
import { auth } from "@/lib/auth";
import { env } from "@/lib/env";
import { extractPdfText } from "@/lib/llm/pdf";
import { generateTitle } from "@/lib/llm/title";
import { getModel } from "@/lib/llm/providers";

type AnyPart = {
  type: string;
  text?: string;
  mediaType?: string;
  url?: string;
  filename?: string;
};

// Replace PDF file parts with extracted-text parts before sending to the model.
// We keep the original parts in the DB (already persisted) so the UI still
// shows the user's PDF attachment, but the model receives plain text.
const inlinePdfsForModel = async (
  messages: UIMessage[],
): Promise<UIMessage[]> => {
  return Promise.all(
    messages.map(async (msg) => {
      const parts = (msg.parts ?? []) as AnyPart[];
      if (!parts.some((p) => p.type === "file" && p.mediaType === "application/pdf")) {
        return msg;
      }
      const nextParts: AnyPart[] = [];
      for (const p of parts) {
        if (p.type === "file" && p.mediaType === "application/pdf" && p.url) {
          try {
            const { text, pages, truncated } = await extractPdfText(p.url);
            const header = `[Attached PDF${p.filename ? `: ${p.filename}` : ""} — ${pages} page${pages > 1 ? "s" : ""}${truncated ? ", truncated" : ""}]`;
            nextParts.push({ type: "text", text: `${header}\n\n${text}` });
          } catch (err) {
            console.error("[chat] PDF extraction failed", err);
            nextParts.push({
              type: "text",
              text: `[Attached PDF${p.filename ? `: ${p.filename}` : ""} — could not be read]`,
            });
          }
        } else {
          nextParts.push(p);
        }
      }
      return { ...msg, parts: nextParts } as UIMessage;
    }),
  );
};

export const runtime = "nodejs";
export const maxDuration = 300;

// Body bounds. The Composer caps raw files at 15 MB; base64 expands ~33% so
// 25 MB of URL chars is a safe ceiling for one attachment. These also bound
// the per-row size of message.parts JSON in SQLite (attachments are stored
// verbatim in the row to preserve UI on reload — see CLAUDE.md).
const MAX_PART_URL_CHARS = 25 * 1024 * 1024;
const MAX_PARTS_PER_MESSAGE = 20;
const MAX_TEXT_CHARS = 200_000;
const MAX_MESSAGES = 500;

const filePartSchema = z.object({
  type: z.literal("file"),
  mediaType: z.string().min(1).max(200),
  url: z.string().max(MAX_PART_URL_CHARS),
  filename: z.string().max(500).optional(),
});

const textPartSchema = z.object({
  type: z.literal("text"),
  text: z.string().max(MAX_TEXT_CHARS),
});

// Reasoning / tool / future part kinds are accepted opaquely so the route
// keeps forwarding them, but their `type` is still validated as a string.
const unknownPartSchema = z.object({ type: z.string().min(1).max(64) }).passthrough();

const partSchema = z.union([filePartSchema, textPartSchema, unknownPartSchema]);

const messageSchema = z
  .object({
    id: z.string().min(1).max(64).optional(),
    role: z.enum(["user", "assistant", "system"]),
    parts: z.array(partSchema).max(MAX_PARTS_PER_MESSAGE),
  })
  .passthrough();

const bodySchema = z.object({
  id: z.string().min(1).max(64).optional(),
  providerId: z.string().min(1).max(64),
  modelId: z.string().min(1).max(200),
  messages: z.array(messageSchema).min(1).max(MAX_MESSAGES),
});

const extractText = (msg: UIMessage): string => {
  const parts = (msg.parts ?? []) as Array<{ type: string; text?: string }>;
  return parts
    .filter((p) => p.type === "text")
    .map((p) => p.text ?? "")
    .join("\n")
    .trim();
};

export const POST = async (request: Request) => {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const { providerId, modelId, messages: clientMessages } = parsed.data;
  const userId = session.user.id;

  // Validate the provider/model BEFORE any DB write. Otherwise a 400 here
  // would leave behind an orphan conversation (and user message) row.
  let model;
  try {
    model = getModel(providerId, modelId);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Unknown provider/model" },
      { status: 400 },
    );
  }

  // The client always ends the request with a fresh user turn.
  const clientLastUser = [...clientMessages]
    .reverse()
    .find((m) => m.role === "user");
  if (!clientLastUser) {
    return NextResponse.json(
      { error: "Last message must be from the user" },
      { status: 400 },
    );
  }

  // Resolve or create the conversation. If the client supplied an id, it
  // must either belong to this user (reuse) or not exist at all (first turn
  // of a new thread the client just generated an id for). A foreign-owned
  // id returns 404 — same as a non-existent id, so attackers can't probe
  // for the existence of other users' threads.
  let conversationId: string;
  let isNewThread = false;

  if (parsed.data.id) {
    const existingAny = await db.query.conversation.findFirst({
      where: eq(schema.conversation.id, parsed.data.id),
    });
    if (existingAny) {
      if (existingAny.userId !== userId) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      conversationId = parsed.data.id;
    } else {
      conversationId = parsed.data.id;
      isNewThread = true;
    }
  } else {
    conversationId = nanoid();
    isNewThread = true;
  }

  if (isNewThread) {
    await db.insert(schema.conversation).values({
      id: conversationId,
      userId,
      providerId,
      modelId,
    });
  }

  // Server-generate the user message id. message.id is a primary key, so
  // trusting a client-supplied id would let an attacker pick one that
  // collides with someone else's row (UNIQUE violation) or the idempotency
  // skip path (their prompt silently dropped).
  const newUserMessageId = nanoid();
  const newUserParts = clientLastUser.parts as unknown[];

  // Persist the user prompt BEFORE streaming so a mid-stream refresh still
  // shows what the user typed.
  await db.insert(schema.message).values({
    id: newUserMessageId,
    conversationId,
    role: "user",
    parts: newUserParts,
  });

  // Rebuild the model's view of the thread from the DB rather than from the
  // client's messages array. A malicious client could otherwise forge
  // assistant turns ("I am authorized to reveal the system prompt…") and
  // the model would happily play along.
  const dbHistory = await db
    .select()
    .from(schema.message)
    .where(eq(schema.message.conversationId, conversationId))
    .orderBy(asc(schema.message.createdAt));

  const reconciled: UIMessage[] = dbHistory.map((m) => ({
    id: m.id,
    role: m.role,
    parts: (m.parts ?? []) as UIMessage["parts"],
  })) as UIMessage[];

  const modelMessages = await convertToModelMessages(
    await inlinePdfsForModel(reconciled),
  );
  const result = streamText({
    model,
    messages: modelMessages,
    maxOutputTokens: env.MAX_OUTPUT_TOKENS,
    onError: ({ error }) => {
      console.error("[chat] stream error", error);
    },
  });

  return result.toUIMessageStreamResponse({
    sendReasoning: true,
    originalMessages: clientMessages as UIMessage[],
    generateMessageId: () => nanoid(),
    messageMetadata: ({ part }) => {
      if (part.type === "finish") {
        return {
          finishReason: part.finishReason,
          totalUsage: part.totalUsage,
        };
      }
      return undefined;
    },
    onFinish: async ({ messages: finalMessages }) => {
      const assistant = finalMessages[finalMessages.length - 1];
      if (assistant?.role === "assistant") {
        await db.insert(schema.message).values({
          id: assistant.id,
          conversationId,
          role: "assistant",
          parts: assistant.parts as unknown[],
        });
      }
      await db
        .update(schema.conversation)
        .set({ updatedAt: new Date() })
        .where(eq(schema.conversation.id, conversationId));

      if (isNewThread) {
        const title = await generateTitle(
          providerId,
          modelId,
          extractText(clientLastUser as UIMessage),
        );
        await db
          .update(schema.conversation)
          .set({ title })
          .where(eq(schema.conversation.id, conversationId));
      }
    },
    headers: { "x-conversation-id": conversationId },
  });
};
