import type { ArtifactKind } from "../types/artifact.js";

export function extractTextSummary(content: string, kind: ArtifactKind, maxLen = 500): string {
  let text = content;
  if (kind === "html" || kind === "svg") {
    text = text.replace(/<script[\s\S]*?<\/script>/gi, "");
    text = text.replace(/<style[\s\S]*?<\/style>/gi, "");
    text = text.replace(/<[^>]+>/g, " ");
    text = text.replace(/&[a-z]+;/gi, " ");
  }
  text = text.replace(/\s+/g, " ").trim();
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen).replace(/\s\S*$/, "") + "…";
}
