"use client";

import type { UIMessage } from "ai";
import Image from "next/image";
import { Bot, FileText, User } from "lucide-react";

import { MarkdownRenderer } from "@/components/chat/markdown-renderer";
import { cn } from "@/lib/utils";

const collectText = (msg: UIMessage) =>
  (msg.parts ?? [])
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("");

type FilePart = {
  type: "file";
  mediaType: string;
  url: string;
  filename?: string;
};

const collectFiles = (msg: UIMessage): FilePart[] =>
  (msg.parts ?? []).filter(
    (p): p is FilePart =>
      p.type === "file" &&
      typeof (p as { mediaType?: string }).mediaType === "string",
  );

type Props = { message: UIMessage; streaming: boolean };

export const Message = ({ message, streaming }: Props) => {
  const isUser = message.role === "user";
  const text = collectText(message);
  const files = collectFiles(message);
  const images = files.filter((f) => f.mediaType.startsWith("image/"));
  const docs = files.filter((f) => !f.mediaType.startsWith("image/"));

  return (
    <div
      className={cn(
        "flex gap-3 px-4 py-5",
        isUser ? "bg-transparent" : "bg-muted/30",
      )}
    >
      <div
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-md border",
          isUser ? "bg-background" : "bg-primary text-primary-foreground",
        )}
      >
        {isUser ? <User className="size-4" /> : <Bot className="size-4" />}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        {images.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {images.map((img, i) => (
              <Image
                key={i}
                src={img.url}
                alt={img.filename ?? "attachment"}
                width={240}
                height={240}
                unoptimized
                className="max-h-60 w-auto rounded-md border"
              />
            ))}
          </div>
        )}
        {docs.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {docs.map((d, i) => (
              <a
                key={i}
                href={d.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm hover:bg-accent"
                title={d.filename ?? d.mediaType}
              >
                <FileText className="size-4 text-muted-foreground" />
                <span className="max-w-[260px] truncate">
                  {d.filename ?? "Document"}
                </span>
                <span className="text-xs text-muted-foreground uppercase">
                  {d.mediaType === "application/pdf"
                    ? "pdf"
                    : d.mediaType.split("/")[1] ?? "file"}
                </span>
              </a>
            ))}
          </div>
        )}
        {text ? (
          <MarkdownRenderer>{text}</MarkdownRenderer>
        ) : streaming && !isUser ? (
          <div className="flex gap-1 pt-1">
            <span className="size-1.5 animate-pulse rounded-full bg-foreground/50" />
            <span className="size-1.5 animate-pulse rounded-full bg-foreground/50 [animation-delay:150ms]" />
            <span className="size-1.5 animate-pulse rounded-full bg-foreground/50 [animation-delay:300ms]" />
          </div>
        ) : null}
      </div>
    </div>
  );
};
