"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { nanoid } from "nanoid";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Composer, type Attachment } from "@/components/chat/composer";
import { Message } from "@/components/chat/message";
import {
  type ModelSelection,
  ProviderModelPicker,
} from "@/components/chat/provider-model-picker";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useProviders } from "@/hooks/use-providers";
import {
  notifyConversationsChanged,
  onChatResetRequested,
} from "@/lib/conversations-events";

const STORAGE_KEY = "chatpasgpt:last-selection";

type Props = {
  conversationId?: string;
  initialMessages?: UIMessage[];
  initialSelection?: ModelSelection;
};

export const ChatThread = ({
  conversationId,
  initialMessages,
  initialSelection,
}: Props) => {
  const { providers } = useProviders();
  const [selection, setSelection] = useState<ModelSelection | null>(
    initialSelection ?? null,
  );
  // Holds the active conversation id. Initialised from the route param when
  // hydrating an existing thread, mutated by handleSend when creating a new
  // one. We only re-sync from the prop when it CHANGES (i.e. navigating
  // between threads) — never on every render, otherwise we'd clobber the id
  // we just generated for a brand-new conversation.
  const conversationIdRef = useRef<string | undefined>(conversationId);
  useEffect(() => {
    conversationIdRef.current = conversationId;
  }, [conversationId]);

  // Restore last selection from storage on mount.
  useEffect(() => {
    if (selection) return;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        setSelection(JSON.parse(raw) as ModelSelection);
      } catch {
        /* noop */
      }
    }
  }, [selection]);

  // Default to first available model — and also fall back here when the
  // current selection points to a provider/model that no longer exists
  // (admin removed it from env, stale localStorage, or stale initialSelection
  // hydrated from an old conversation row). Without this fallback the picker
  // appears blank and every send returns 400.
  useEffect(() => {
    if (providers.length === 0) return;
    const isValid =
      selection !== null &&
      (providers
        .find((p) => p.id === selection.providerId)
        ?.models.some((m) => m.id === selection.modelId) ??
        false);
    if (isValid) return;
    const first = providers[0];
    const m = first?.models[0];
    if (first && m) setSelection({ providerId: first.id, modelId: m.id });
  }, [providers, selection]);

  // Persist selection.
  useEffect(() => {
    if (selection) localStorage.setItem(STORAGE_KEY, JSON.stringify(selection));
  }, [selection]);

  // Selection has to be readable inside the transport at SEND time, but the
  // transport itself must be stable — useChat keeps its initial Chat instance
  // (with its captured transport) and never swaps it when `transport` changes.
  // So we route selection through a ref the closure reads at call time.
  const selectionRef = useRef<ModelSelection | null>(selection);
  useEffect(() => {
    selectionRef.current = selection;
  }, [selection]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        prepareSendMessagesRequest: ({ messages, id }) => ({
          body: {
            id: conversationIdRef.current ?? id,
            providerId: selectionRef.current?.providerId,
            modelId: selectionRef.current?.modelId,
            messages,
          },
        }),
      }),
    [],
  );

  const {
    messages,
    sendMessage,
    status,
    stop,
    error,
    setMessages,
  } = useChat({
    // IMPORTANT: only set `id` when we actually have one. If we pass
    // `id: undefined`, useChat detects the key in options, compares it to
    // its internal auto-generated id, finds them different, and recreates
    // the Chat instance on every render — wiping messages mid-stream.
    ...(conversationId ? { id: conversationId } : {}),
    transport,
    onError: (err) => {
      toast.error(err.message || "Stream failed");
    },
    onFinish: ({ message }) => {
      // Stream done — title may have been auto-generated server-side, so
      // ask the sidebar to refetch the conversations list.
      notifyConversationsChanged();

      // Warn the user when the model was cut off by the token budget so
      // they know it's not the natural end of the answer.
      const meta = message.metadata as
        | { finishReason?: string }
        | undefined;
      if (meta?.finishReason === "length") {
        toast.warning(
          "Response was cut off — token limit reached. Increase MAX_OUTPUT_TOKENS or ask the model to continue.",
        );
      }
    },
  });

  useEffect(() => {
    if (initialMessages?.length) setMessages(initialMessages);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // Reset hook: triggered by the sidebar's "New chat" button. We can't rely
  // on remount because our URL changes via history.replaceState (Next router
  // is unaware), so a Link to "/" is seen as a no-op and the component is
  // reused. Wipe state explicitly instead.
  useEffect(
    () =>
      onChatResetRequested(() => {
        // Abort any in-flight stream first — otherwise its onFinish writes
        // the assistant reply to the OLD conversation while useChat keeps
        // appending chunks into the now-empty messages array of the new
        // thread, leaving the two views desynced.
        stop();
        setMessages([]);
        conversationIdRef.current = undefined;
      }),
    [setMessages, stop],
  );

  const streaming = status === "submitted" || status === "streaming";

  const visionEnabled = useMemo(() => {
    if (!selection) return false;
    const p = providers.find((p) => p.id === selection.providerId);
    return p?.models.find((m) => m.id === selection.modelId)?.vision ?? false;
  }, [providers, selection]);

  // Auto-scroll to bottom on new messages.
  const bottomRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const handleSend = async (text: string, attachments: Attachment[]) => {
    if (!selection) {
      toast.error("Pick a model first");
      return;
    }
    const parts: UIMessage["parts"] = [];
    for (const a of attachments) {
      parts.push({
        type: "file",
        mediaType: a.mediaType,
        url: a.url,
        filename: a.name,
      });
    }
    if (text) parts.push({ type: "text", text });

    const isFirstTurn = messages.length === 0 && !conversationIdRef.current;
    const newConversationId = isFirstTurn ? nanoid() : conversationIdRef.current;
    conversationIdRef.current = newConversationId;

    console.log("[chat] send", {
      isFirstTurn,
      conversationId: newConversationId,
      providerId: selection.providerId,
      modelId: selection.modelId,
      partsCount: parts.length,
    });

    if (isFirstTurn && newConversationId) {
      window.history.replaceState(null, "", `/c/${newConversationId}`);
      setTimeout(() => notifyConversationsChanged(), 200);
    }

    try {
      await sendMessage({ role: "user", parts });
    } catch (err) {
      console.error("[chat] sendMessage threw", err);
      toast.error(
        err instanceof Error ? err.message : "Failed to send message",
      );
    }
  };

  const lastMessage = messages[messages.length - 1];
  const showThinkingPlaceholder =
    streaming && (!lastMessage || lastMessage.role === "user");

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b bg-background px-4 py-2">
        <div className="flex items-center gap-3">
          <ProviderModelPicker value={selection} onChange={setSelection} />
          {streaming && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="size-1.5 animate-pulse rounded-full bg-primary" />
              {status === "submitted" ? "Sending…" : "Streaming…"}
            </span>
          )}
        </div>
        {error && (
          <span className="truncate text-xs text-destructive">
            {error.message}
          </span>
        )}
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto w-full max-w-3xl">
          {messages.length === 0 && !streaming ? (
            <div className="flex h-[60vh] flex-col items-center justify-center text-center text-muted-foreground">
              <p className="text-lg font-medium">Start a new conversation</p>
              <p className="text-sm">
                Pick a model above and send your first message.
              </p>
            </div>
          ) : (
            <>
              {messages.map((m, i) => (
                <Message
                  key={m.id}
                  message={m}
                  streaming={
                    streaming &&
                    i === messages.length - 1 &&
                    m.role === "assistant"
                  }
                />
              ))}
              {showThinkingPlaceholder && (
                <Message
                  message={{
                    id: "__placeholder__",
                    role: "assistant",
                    parts: [],
                  }}
                  streaming
                />
              )}
            </>
          )}
          <div ref={bottomRef} />
        </div>
      </ScrollArea>

      <div className="shrink-0">
        <Composer
          disabled={!selection}
          streaming={streaming}
          acceptImages={visionEnabled}
          onSend={handleSend}
          onStop={stop}
        />
      </div>
    </div>
  );
};
