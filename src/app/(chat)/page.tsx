import { ChatThread } from "@/components/chat/chat-thread";

export default function NewChatPage() {
  // `key="new"` forces a fresh ChatThread instance every time we land here,
  // so navigating from /c/<id> back to "New chat" wipes useChat state and
  // gives us an empty thread instead of inheriting the previous one.
  return <ChatThread key="new" />;
}
