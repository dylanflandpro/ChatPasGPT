import { and, asc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { UIMessage } from "ai";

import { ChatThread } from "@/components/chat/chat-thread";
import { db, schema } from "@/db/client";
import { auth } from "@/lib/auth";

export default async function ConversationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");

  const conversation = await db.query.conversation.findFirst({
    where: and(
      eq(schema.conversation.id, id),
      eq(schema.conversation.userId, session.user.id),
    ),
  });
  if (!conversation) notFound();

  const rows = await db
    .select()
    .from(schema.message)
    .where(eq(schema.message.conversationId, id))
    .orderBy(asc(schema.message.createdAt));

  const initialMessages = rows.map(
    (m): UIMessage => ({
      id: m.id,
      role: m.role as UIMessage["role"],
      parts: (m.parts ?? []) as UIMessage["parts"],
    }),
  );

  return (
    <ChatThread
      key={conversation.id}
      conversationId={conversation.id}
      initialMessages={initialMessages}
      initialSelection={{
        providerId: conversation.providerId,
        modelId: conversation.modelId,
      }}
    />
  );
}
