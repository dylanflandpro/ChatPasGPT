import { NextResponse } from "next/server";
import {
  convertToModelMessages,
  streamText,
  type UIMessage,
} from "ai";
import { and, eq } from "drizzle-orm";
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

const bodySchema = z.object({
  id: z.string().optional(), // conversation id from the client
  providerId: z.string(),
  modelId: z.string(),
  messages: z.array(z.any()).min(1),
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

  const json = await request.json();
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { providerId, modelId, messages } = parsed.data;
  const uiMessages = messages as UIMessage[];
  const userId = session.user.id;
  const conversationId = parsed.data.id ?? nanoid();

  // Upsert: if a conversation with this id exists for the user, reuse it.
  // Otherwise create it. The client always sends an id (useChat generates one
  // when no thread is loaded), so we treat "missing in DB" as "new thread"
  // rather than as a 404.
  const existing = await db.query.conversation.findFirst({
    where: and(
      eq(schema.conversation.id, conversationId),
      eq(schema.conversation.userId, userId),
    ),
  });
  const isNewThread = !existing;
  if (isNewThread) {
    await db.insert(schema.conversation).values({
      id: conversationId,
      userId,
      providerId,
      modelId,
    });
  }

  // Persist the latest user message (the client only sends the new one when
  // sendMessage is called, then the full thread when streaming resumes).
  const lastUser = [...uiMessages].reverse().find((m) => m.role === "user");
  if (lastUser) {
    const exists = await db.query.message.findFirst({
      where: eq(schema.message.id, lastUser.id),
    });
    if (!exists) {
      await db.insert(schema.message).values({
        id: lastUser.id,
        conversationId,
        role: "user",
        parts: lastUser.parts as unknown[],
      });
    }
  }

  let model;
  try {
    model = getModel(providerId, modelId);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Unknown provider/model" },
      { status: 400 },
    );
  }

  const modelMessages = await convertToModelMessages(
    await inlinePdfsForModel(uiMessages),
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
    originalMessages: uiMessages,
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

      if (isNewThread && lastUser) {
        const title = await generateTitle(
          providerId,
          modelId,
          extractText(lastUser),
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
