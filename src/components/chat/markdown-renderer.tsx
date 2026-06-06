"use client";

import { memo } from "react";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

import { CodeBlock } from "@/components/chat/code-block";
import { cn } from "@/lib/utils";

type Props = { children: string };

const Renderer = ({ children }: Props) => (
  <div
    className={cn(
      "prose prose-sm max-w-none dark:prose-invert",
      "prose-pre:bg-transparent prose-pre:p-0",
      "prose-code:before:hidden prose-code:after:hidden",
    )}
  >
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeKatex]}
      components={{
        code(props) {
          const { className, children, ...rest } = props;
          const match = /language-(\w+)/.exec(className ?? "");
          const text = String(children ?? "").replace(/\n$/, "");
          // Inline code: no language and no newline.
          if (!match && !text.includes("\n")) {
            return (
              <code
                {...rest}
                className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.875em]"
              >
                {children}
              </code>
            );
          }
          return <CodeBlock code={text} language={match?.[1] ?? "text"} />;
        },
        a({ children, ...rest }) {
          return (
            <a
              {...rest}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-4"
            >
              {children}
            </a>
          );
        },
      }}
    >
      {children}
    </ReactMarkdown>
  </div>
);

export const MarkdownRenderer = memo(Renderer, (a, b) => a.children === b.children);
