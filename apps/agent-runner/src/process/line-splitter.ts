/**
 * Hands complete lines of a stream to onLine as they come, and the rest at
 * the end. Of a line longer than maxChars only the start is kept, so a
 * stream without line breaks can't fill the memory.
 */
export function lineSplitter(
  onLine: ((line: string) => void) | undefined,
  maxChars = Number.POSITIVE_INFINITY,
) {
  let pending = "";
  const cap = (line: string) =>
    line.length > maxChars ? line.slice(0, maxChars) : line;
  return {
    push(chunk: string) {
      if (!onLine) return;
      const lines = chunk.split("\n");
      const rest = lines.pop() ?? "";
      for (const line of lines) {
        onLine(cap(pending + line));
        pending = "";
      }
      pending = cap(pending + rest);
    },
    end() {
      if (pending && onLine) onLine(pending);
      pending = "";
    },
  };
}
