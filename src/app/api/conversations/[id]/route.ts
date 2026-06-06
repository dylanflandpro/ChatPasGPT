import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import { db, schema } from "@/db/client";
import { auth } from "@/lib/auth";

const patchSchema = z.object({
  title: z.string().trim().min(1).max(120),
});

export const runtime = "nodejs";

const requireOwner = async (request: Request, id: string) => {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) return { error: "unauth" as const };
  const owned = await db.query.conversation.findFirst({
    where: and(
      eq(schema.conversation.id, id),
      eq(schema.conversation.userId, session.user.id),
    ),
  });
  if (!owned) return { error: "notfound" as const };
  return { session, conversation: owned };
};

export const GET = async (
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) => {
  const { id } = await ctx.params;
  const result = await requireOwner(request, id);
  if (result.error === "unauth") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (result.error === "notfound") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const messages = await db
    .select()
    .from(schema.message)
    .where(eq(schema.message.conversationId, id))
    .orderBy(asc(schema.message.createdAt));

  return NextResponse.json({
    conversation: result.conversation,
    messages: messages.map((m) => ({
      id: m.id,
      role: m.role,
      parts: m.parts ?? [],
    })),
  });
};

export const DELETE = async (
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) => {
  const { id } = await ctx.params;
  const result = await requireOwner(request, id);
  if (result.error === "unauth") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (result.error === "notfound") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  await db.delete(schema.conversation).where(eq(schema.conversation.id, id));
  return NextResponse.json({ ok: true });
};

export const PATCH = async (
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) => {
  const { id } = await ctx.params;
  const result = await requireOwner(request, id);
  if (result.error === "unauth") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (result.error === "notfound") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }
  await db
    .update(schema.conversation)
    .set({ title: parsed.data.title })
    .where(eq(schema.conversation.id, id));
  return NextResponse.json({ ok: true });
};
