const PART_TARGET = 4000;
// Kaneo's limit for one thread entry.
const PART_MAX = 8000;

const PARAGRAPH = 0;
const LINE = 1;
const SENTENCE = 2;
type Level = typeof PARAGRAPH | typeof LINE | typeof SENTENCE;
type Boundary = { at: number; level: Level };

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const CLOSING_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

/** Each fenced code block as [start, end), its opening and closing lines included. */
function fencedBlocks(text: string): Array<[number, number]> {
  const blocks: Array<[number, number]> = [];
  let open: { start: number; fence: string } | null = null;
  let position = 0;
  for (const line of text.split("\n")) {
    const end = Math.min(position + line.length + 1, text.length);
    const fence: string | undefined = (open ? CLOSING_FENCE : FENCE).exec(
      line,
    )?.[1];
    if (!open) {
      if (fence) open = { start: position, fence };
    } else if (
      fence &&
      fence[0] === open.fence[0] &&
      fence.length >= open.fence.length
    ) {
      blocks.push([open.start, end]);
      open = null;
    }
    position = end;
  }
  if (open) blocks.push([open.start, text.length]);
  return blocks;
}

/** Where a part may end, with the best level at each position, in order. */
function boundaries(text: string): Boundary[] {
  const best = new Map<number, Level>();
  const add = (at: number, level: Level) => {
    if (at > 0 && (best.get(at) ?? SENTENCE + 1) > level) best.set(at, level);
  };
  for (const match of text.matchAll(/\n(?:[ \t]*\n)+/g))
    add(match.index + match[0].length, PARAGRAPH);
  for (const match of text.matchAll(/\n/g)) add(match.index + 1, LINE);
  for (const match of text.matchAll(/[.!?]["')\]]*[ \t]+/g))
    add(match.index + match[0].length, SENTENCE);
  add(text.length, PARAGRAPH);
  return [...best]
    .map(([at, level]) => ({ at, level }))
    .sort((a, b) => a.at - b.at);
}

/**
 * Splits a long Markdown message into parts of about 4000 characters,
 * never more than 8000: at a paragraph, else a line, else a sentence,
 * else anywhere. A fenced code block stays whole while its part still fits.
 * The parts join back into the message exactly.
 */
export function splitMessage(
  text: string,
  target = PART_TARGET,
  max = PART_MAX,
): string[] {
  if (text.length <= target) return text ? [text] : [];
  const blocks = fencedBlocks(text);
  const blockAround = (at: number) =>
    blocks.find(([start, end]) => start < at && at < end);
  const all = boundaries(text);

  // The last boundary in (from, to] of at most this level.
  const latest = (from: number, to: number, level: Level, inBlock = false) => {
    let low = 0;
    let high = all.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (all[middle]!.at <= to) low = middle + 1;
      else high = middle;
    }
    for (let index = low - 1; index >= 0 && all[index]!.at > from; index--) {
      const { at, level: found } = all[index]!;
      if (found <= level && (inBlock || !blockAround(at))) return at;
    }
    return undefined;
  };

  const findCut = (start: number) => {
    const half = start + Math.floor(target / 2);
    const goal = start + target;
    // Near the target, outside code blocks.
    for (const level of [PARAGRAPH, LINE, SENTENCE] as const) {
      const at = latest(half, goal, level);
      if (at) return at;
    }
    // The target falls in a code block: end the part after it if it fits.
    const block = blockAround(goal);
    if (block && block[1] - start <= max) return block[1];
    // Earlier, outside code blocks; else inside one.
    for (const level of [PARAGRAPH, LINE, SENTENCE] as const) {
      const at = latest(start, half, level);
      if (at) return at;
    }
    const at =
      latest(start, goal, LINE, true) ?? latest(start, goal, SENTENCE, true);
    if (at) return at;
    // Never between the two halves of a surrogate pair.
    const code = text.charCodeAt(goal - 1);
    return code >= 0xd800 && code <= 0xdbff ? goal - 1 : goal;
  };

  const parts: string[] = [];
  let start = 0;
  while (text.length - start > target) {
    const cut = findCut(start);
    parts.push(text.slice(start, cut));
    start = cut;
  }
  if (start < text.length) parts.push(text.slice(start));
  return parts;
}
