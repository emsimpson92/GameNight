const TIMESTAMP = /^<t:(\d+)(?::[a-z])?>$/i;

/** Reads a Discord timestamp such as `<t:1798403400:F>`, which is what `@time` inserts, in milliseconds. Undefined if it isn't one. */
export function parseTimestamp(text: string): number | undefined {
  const [, seconds] = TIMESTAMP.exec(text.trim()) ?? [];

  return seconds === undefined ? undefined : Number(seconds) * 1000;
}
