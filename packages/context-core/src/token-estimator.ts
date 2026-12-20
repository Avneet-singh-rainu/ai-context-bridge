// Rough token estimates for chat context limits. No DOM and no Node APIs.

/** About four characters per token in English. */
export const approxTokens = (text: string) => Math.ceil(text.length / 4);

/** `1.6k` style estimate, matching the capture panel's `~1.6k` labels. */
export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens < 1000) return String(Math.round(tokens));
  const thousands = Math.round(tokens / 100) / 10;
  return `${thousands}k`;
}
