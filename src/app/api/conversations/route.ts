import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";

import { db, schema } from "@/db/client";
import { auth } from "@/lib/auth";

export const runtime = "nodejs";

export const GET = async (request: Request) => {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const rows = await db
    .select({
      id: schema.conversation.id,
      title: schema.conversation.title,
      updatedAt: schema.conversation.updatedAt,
    })
    .from(schema.conversation)
    .where(eq(schema.conversation.userId, session.user.id))
    .orderBy(desc(schema.conversation.updatedAt))
    .limit(200);
  return NextResponse.json({ conversations: rows });
};
