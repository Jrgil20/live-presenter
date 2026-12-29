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
