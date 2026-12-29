/**
 * Reads the first variable in `names` that has a value, trimmed. Blank and
 * whitespace-only values count as unset, so exporting an empty line from
 * `.env.example` never hides a default or a fallback variable.
 */
export function readEnv(env: NodeJS.ProcessEnv, ...names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) {
      return value;
    }
  }
  return undefined;
}

/**
 * Whether `url` is served by OpenAI itself. Compares the parsed origin, so other
 * hosts, plain HTTP and look-alike names never qualify for `OPENAI_API_KEY`.
 */
export function isOpenAiUrl(url: string): boolean {
  return hasOrigin(url, "https://api.openai.com");
}

export function hasOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}
