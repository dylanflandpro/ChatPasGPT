// Lightweight event bus to notify the sidebar and the chat thread of
// out-of-band state changes. Client-only — guard against SSR.

const CHANGED = "conversations:changed";
const RESET = "chat:reset";

export const notifyConversationsChanged = () => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CHANGED));
};

export const onConversationsChanged = (handler: () => void) => {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGED, handler);
  return () => window.removeEventListener(CHANGED, handler);
};

// Tell the active ChatThread to wipe its useChat state and behave as if
// the user just landed on a fresh /. Combined with a URL update via
// history.replaceState, this gives the user a clean slate without doing a
// real Next navigation (which would unmount the component mid-stream).
export const requestChatReset = () => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(RESET));
};

export const onChatResetRequested = (handler: () => void) => {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(RESET, handler);
  return () => window.removeEventListener(RESET, handler);
};
