import "server-only";
import { generateText } from "ai";

import { getModel } from "@/lib/llm/providers";

export const generateTitle = async (
  providerId: string,
  modelId: string,
  firstUserMessage: string,
): Promise<string> => {
  try {
    const { text } = await generateText({
      model: getModel(providerId, modelId),
      maxOutputTokens: 24,
      temperature: 0.3,
      system:
        "Summarise the user's first message as a thread title in 3 to 6 words. No quotes, no trailing punctuation, no emoji, no prefix.",
      prompt: firstUserMessage.slice(0, 800),
    });
    return text.replace(/["'.]/g, "").trim().slice(0, 80) || "New chat";
  } catch {
    return firstUserMessage.slice(0, 60).trim() || "New chat";
  }
};
