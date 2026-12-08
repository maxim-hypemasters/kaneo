// One domain per line; commas and spaces separate them too. The server checks
// each one, so this only tidies what was typed.
export function parseDomains(text: string): string[] {
  const domains = text
    .split(/[\s,;]+/)
    .map((domain) => domain.trim().toLowerCase().replace(/^@+/, ""))
    .filter(Boolean);
  return [...new Set(domains)];
}
