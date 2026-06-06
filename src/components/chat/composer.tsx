"use client";

import { FileText, Paperclip, Send, Square, X } from "lucide-react";
import Image from "next/image";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export type Attachment = {
  url: string; // data: URL
  mediaType: string;
  name: string;
};

type Props = {
  disabled: boolean;
  streaming: boolean;
  acceptImages: boolean;
  onSend: (text: string, attachments: Attachment[]) => void;
  onStop: () => void;
};

const MAX_FILE_MB = 15;

const readAsDataURL = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export const Composer = ({
  disabled,
  streaming,
  acceptImages,
  onSend,
  onStop,
}: Props) => {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const autoresize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, []);

  useEffect(() => autoresize(), [text, autoresize]);

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed && attachments.length === 0) return;
    if (disabled) return;
    onSend(trimmed, attachments);
    setText("");
    setAttachments([]);
  };

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const next: Attachment[] = [];
    for (const f of Array.from(files)) {
      const isImage = f.type.startsWith("image/");
      const isPdf = f.type === "application/pdf";
      if (!isPdf && !(acceptImages && isImage)) {
        toast.error(
          `${f.name}: ${isImage ? "current model has no vision support" : "unsupported file type"}`,
        );
        continue;
      }
      if (f.size > MAX_FILE_MB * 1024 * 1024) {
        toast.error(`${f.name} is larger than ${MAX_FILE_MB} MB`);
        continue;
      }
      next.push({
        url: await readAsDataURL(f),
        mediaType: f.type,
        name: f.name,
      });
    }
    setAttachments((prev) => [...prev, ...next]);
  };

  const accept = acceptImages
    ? "image/*,application/pdf"
    : "application/pdf";

  return (
    <div className="border-t bg-background p-3">
      <div className="mx-auto w-full max-w-3xl space-y-2">
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {attachments.map((a, i) => {
              const isImage = a.mediaType.startsWith("image/");
              return (
                <div
                  key={i}
                  className={cn(
                    "relative overflow-hidden rounded-md border bg-muted/40",
                    isImage ? "size-16" : "flex h-16 items-center gap-2 px-3",
                  )}
                >
                  {isImage ? (
                    <Image
                      src={a.url}
                      alt={a.name}
                      fill
                      unoptimized
                      className="object-cover"
                    />
                  ) : (
                    <>
                      <FileText className="size-5 shrink-0 text-muted-foreground" />
                      <span className="max-w-[180px] truncate text-xs">
                        {a.name}
                      </span>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((_, j) => j !== i))
                    }
                    className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white"
                  >
                    <X className="size-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div
          className={cn(
            "flex items-end gap-2 rounded-xl border bg-background p-2 shadow-sm",
            "focus-within:ring-2 focus-within:ring-ring",
          )}
        >
          <input
            ref={fileRef}
            type="file"
            accept={accept}
            multiple
            hidden
            onChange={(e) => {
              void onFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-8 shrink-0"
            onClick={() => fileRef.current?.click()}
            disabled={streaming}
            title={
              acceptImages
                ? "Attach image or PDF"
                : "Attach PDF (select a vision model to attach images)"
            }
          >
            <Paperclip className="size-4" />
          </Button>
          <Textarea
            ref={textareaRef}
            rows={1}
            value={text}
            placeholder="Send a message…"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            className="max-h-60 min-h-9 resize-none border-0 bg-transparent p-1 shadow-none focus-visible:ring-0"
            disabled={disabled}
          />
          {streaming ? (
            <Button
              type="button"
              size="icon"
              variant="secondary"
              className="size-8 shrink-0"
              onClick={onStop}
              title="Stop generation"
            >
              <Square className="size-4" />
            </Button>
          ) : (
            <Button
              type="button"
              size="icon"
              className="size-8 shrink-0"
              onClick={submit}
              disabled={disabled || (!text.trim() && attachments.length === 0)}
              title="Send"
            >
              <Send className="size-4" />
            </Button>
          )}
        </div>
        <p className="text-center text-xs text-muted-foreground">
          Press Enter to send · Shift+Enter for newline · PDF/image up to {MAX_FILE_MB}&nbsp;MB
        </p>
      </div>
    </div>
  );
};
