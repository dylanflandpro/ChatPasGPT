"use client";

import {
  LogOut,
  MessageSquarePlus,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { signOut } from "@/lib/auth-client";
import {
  onConversationsChanged,
  requestChatReset,
} from "@/lib/conversations-events";
import { cn } from "@/lib/utils";

type ConversationItem = {
  id: string;
  title: string;
  updatedAt: string;
};

type Props = { user: { name: string; email: string } };

const fetchConversations = async () => {
  const res = await fetch("/api/conversations");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { conversations: ConversationItem[] };
  return data.conversations;
};

export const Sidebar = ({ user }: Props) => {
  const router = useRouter();
  const pathname = usePathname();
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(() => {
    fetchConversations()
      .then(setConversations)
      .catch((err: unknown) =>
        toast.error(err instanceof Error ? err.message : "Failed to load"),
      )
      .finally(() => setLoading(false));
  }, []);

  // Initial load + refetch when navigating between threads.
  useEffect(() => {
    refresh();
  }, [refresh, pathname]);

  // Refetch whenever ChatThread tells us the list changed
  // (new thread created, stream finished with auto-title, deletion…).
  useEffect(() => onConversationsChanged(refresh), [refresh]);

  const onDelete = async (id: string) => {
    const prev = conversations;
    setConversations((c) => c.filter((x) => x.id !== id));
    const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setConversations(prev);
      toast.error("Could not delete");
      return;
    }
    if (pathname === `/c/${id}`) router.push("/");
  };

  return (
    <aside className="flex h-full w-64 flex-col border-r bg-sidebar text-sidebar-foreground">
      <div className="p-3">
        <Button
          variant="outline"
          className="w-full justify-start gap-2"
          onClick={() => {
            // Cover three situations:
            //  1. We're rendering (chat)/page.tsx, URL is "/", state empty
            //     → all calls below are no-ops, user stays put.
            //  2. We're rendering (chat)/page.tsx, URL mutated to /c/<id> via
            //     replaceState. Next still thinks the page module is "/".
            //     router.replace("/") will not remount, so we must wipe state
            //     in-place via the event and fix the URL bar ourselves.
            //  3. We're on a real /c/<id> route. router.replace("/") triggers
            //     a real navigation, ChatThread remounts fresh — the reset
            //     event is harmless in that case.
            requestChatReset();
            if (window.location.pathname !== "/") {
              window.history.replaceState(null, "", "/");
            }
            if (pathname !== "/") {
              router.replace("/");
            }
          }}
        >
          <MessageSquarePlus className="size-4" />
          New chat
        </Button>
      </div>

      {/* Radix wraps the content in a display:table div, which grows with long
          titles and pushes the row menu out of the sidebar. */}
      <ScrollArea className="flex-1 px-2 [&>[data-slot=scroll-area-viewport]>div]:block!">
        <ul className="space-y-1 pb-3">
          {loading &&
            Array.from({ length: 6 }).map((_, i) => (
              <li key={i} className="px-2 py-1.5">
                <Skeleton className="h-5 w-full" />
              </li>
            ))}
          {!loading && conversations.length === 0 && (
            <li className="px-2 py-4 text-center text-xs text-muted-foreground">
              No conversations yet.
            </li>
          )}
          {conversations.map((c) => {
            const active = pathname === `/c/${c.id}`;
            return (
              <li key={c.id} className="group flex items-center">
                <Link
                  href={`/c/${c.id}`}
                  className={cn(
                    "flex-1 truncate rounded-md px-2 py-1.5 text-sm",
                    "hover:bg-sidebar-accent",
                    active && "bg-sidebar-accent font-medium",
                  )}
                  title={c.title}
                >
                  {c.title}
                </Link>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 opacity-0 group-hover:opacity-100 data-[state=open]:opacity-100"
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      className="text-destructive focus:text-destructive"
                      onSelect={() => void onDelete(c.id)}
                    >
                      <Trash2 className="size-4" />
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      </ScrollArea>

      <div className="border-t p-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="w-full justify-start gap-2">
              <div className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                {user.name?.[0]?.toUpperCase() ?? "?"}
              </div>
              <div className="min-w-0 flex-1 text-left">
                <div className="truncate text-sm">{user.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {user.email}
                </div>
              </div>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="w-56">
            <DropdownMenuItem
              onSelect={async () => {
                await signOut();
                router.replace("/login");
                router.refresh();
              }}
            >
              <LogOut className="size-4" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </aside>
  );
};
