import "server-only";
import { extractText, getDocumentProxy } from "unpdf";

const MAX_CHARS_PER_PDF = 200_000;
// 20 MB of raw bytes. The Composer caps uploads at 15 MB; base64 expands
// ~33%, so a real client payload tops out near 20 MB. The cap exists to
// bound the server allocation when a request bypasses the client check.
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_BASE64_PAYLOAD_CHARS = Math.ceil((MAX_PDF_BYTES * 4) / 3) + 16;

const dataUrlToBytes = (url: string): Uint8Array => {
  const comma = url.indexOf(",");
  if (comma === -1) throw new Error("Malformed data URL");
  const meta = url.slice(0, comma);
  if (!meta.includes(";base64")) {
    // Non-base64 data URLs would need percent-decoding to a byte buffer,
    // not UTF-8. We don't generate them anywhere (Composer always uses
    // FileReader.readAsDataURL, which yields base64) so reject up-front
    // rather than carry a fragile decoder.
    throw new Error("Only base64-encoded data URLs are supported");
  }
  const payload = url.slice(comma + 1);
  if (payload.length > MAX_BASE64_PAYLOAD_CHARS) {
    throw new Error("PDF exceeds size limit");
  }
  const buf = Buffer.from(payload, "base64");
  if (buf.byteLength > MAX_PDF_BYTES) {
    throw new Error("PDF exceeds size limit");
  }
  return new Uint8Array(buf);
};

export const extractPdfText = async (
  url: string,
): Promise<{ text: string; pages: number; truncated: boolean }> => {
  // Only data: URLs are accepted. Fetching arbitrary URLs server-side would
  // be a request-forgery vector — an attacker could point the chat route
  // at internal metadata endpoints or local files and have the response
  // inlined into the model prompt.
  if (!url.startsWith("data:")) {
    throw new Error("PDF URL must be a data: URL");
  }
  const bytes = dataUrlToBytes(url);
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
