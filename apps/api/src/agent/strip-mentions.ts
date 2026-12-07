// No word boundary after the tag name: parseMentionIds needs none, so
// <kaneo-mentionx id="..."> would still notify.
const LABELLED_MENTION = /<kaneo-mention[^>]*?\blabel="([^"]*)"[^>]*>?/gi;
const MENTION_TAG = /<\/?kaneo-mention[^>]*>?/gi;
const MENTION_PREFIX = /<(\/?kaneo-mention)/gi;

// The model reads text anyone can write, so its output must not mention, and
// thereby notify, people. A mention keeps its label as plain text.
export function stripMentions(text: string) {
  let previous: string;
  let current = text;
  do {
    previous = current;
    current = current.replace(LABELLED_MENTION, "$1").replace(MENTION_TAG, "");
  } while (current !== previous);
  // Backstop should the patterns above ever miss a tag parseMentionIds reads.
  return current.replace(MENTION_PREFIX, "&lt;$1").trim();
}
