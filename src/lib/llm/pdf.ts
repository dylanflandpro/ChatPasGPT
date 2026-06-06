import "server-only";
import { extractText, getDocumentProxy } from "unpdf";

const MAX_CHARS_PER_PDF = 200_000;

const dataUrlToBytes = (url: string): Uint8Array => {
  const comma = url.indexOf(",");
  if (comma === -1) throw new Error("Malformed data URL");
  const meta = url.slice(0, comma);
  const payload = url.slice(comma + 1);
  if (meta.includes(";base64")) {
    return new Uint8Array(Buffer.from(payload, "base64"));
  }
  return new Uint8Array(Buffer.from(decodeURIComponent(payload), "utf-8"));
};

export const extractPdfText = async (
  url: string,
): Promise<{ text: string; pages: number; truncated: boolean }> => {
  const bytes =
    url.startsWith("data:")
      ? dataUrlToBytes(url)
      : new Uint8Array(await (await fetch(url)).arrayBuffer());
  const pdf = await getDocumentProxy(bytes);
  const { text, totalPages } = await extractText(pdf, { mergePages: true });
  const joined = Array.isArray(text) ? text.join("\n\n") : text;
  const truncated = joined.length > MAX_CHARS_PER_PDF;
  return {
    text: truncated ? joined.slice(0, MAX_CHARS_PER_PDF) : joined,
    pages: totalPages,
    truncated,
  };
};
