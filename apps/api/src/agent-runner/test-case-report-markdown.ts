import { stripMentions } from "../agent/strip-mentions";
import { pullRequestTitle } from "./pull-request-title";
import type { REPORT_ROUND_STATUSES } from "./schema";

type RoundStatus = (typeof REPORT_ROUND_STATUSES)[number];

export type ReportFile = {
  filename: string;
  url: string;
  contentType: string;
  size: number;
};

export type ReportRound = {
  status: RoundStatus;
  summary: string;
  files: ReportFile[];
};

export type ReportNote = "no_storage" | "storage_failed" | null;

const STATUS_LABELS: Record<RoundStatus, string> = {
  passed: "Passed",
  failed: "Failed",
  blocked: "Blocked",
};

const NOTES: Record<NonNullable<ReportNote>, string> = {
  no_storage:
    "_The evidence files weren't attached: this HypeHub instance has no file storage._",
  storage_failed: "_The evidence files weren't attached: storing them failed._",
};

// Only Kaneo adds evidence. A summary keeps no attachment tags, images or
// mentions of its own, so the model can neither point readers at remote files
// nor notify anyone.
const ATTACHMENT_TAG = /<\/?kaneo-attachment[^>]*>?/gi;
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\([^)]*\)/g;
const HTML_IMAGE = /<img\b[^>]*>?/gi;

function cleanSummary(text: string) {
  return stripMentions(
    text
      .replace(ATTACHMENT_TAG, "")
      .replace(MARKDOWN_IMAGE, "$1")
      .replace(HTML_IMAGE, ""),
  );
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const escapeMarkdownText = (value: string) =>
  value.replace(/[\\[\]]/g, (character) => `\\${character}`);

// encodeURIComponent leaves parentheses alone, and one would end the link.
const PARENS: Record<string, string> = { "(": "%28", ")": "%29" };
const markdownUrl = (url: string) =>
  url.replace(
    /[\s()<>]/g,
    (character) => PARENS[character] ?? encodeURIComponent(character),
  );

// The same markup a comment upload gets in the web app: images show inline,
// other files as an attachment card.
function fileMarkdown(file: ReportFile) {
  if (file.contentType.startsWith("image/"))
    return `![${escapeMarkdownText(file.filename)}](${markdownUrl(file.url)})`;
  return `<kaneo-attachment url="${escapeHtml(file.url)}" filename="${escapeHtml(file.filename)}" mime-type="${escapeHtml(file.contentType)}" size="${file.size}" />`;
}

/**
 * Hermes Agent's report on one test case: the result and where it was
 * checked, then what each round found, with its evidence.
 */
export function testCaseReportMarkdown(report: {
  pullRequestUrl: string;
  branch: string;
  rounds: ReportRound[];
  note: ReportNote;
}) {
  const { rounds } = report;
  const last = rounds[rounds.length - 1];
  if (!last) throw new Error("A report has at least one round");
  const pullRequest = `[${pullRequestTitle(report.pullRequestUrl)}](${markdownUrl(report.pullRequestUrl)})`;
  const result = `**${STATUS_LABELS[last.status]}**${rounds.length > 1 ? ` after ${rounds.length} rounds` : ""}`;
  const parts = [
    `${result}, checked against ${pullRequest} from \`${report.branch.replace(/`/g, "")}\`.`,
  ];
  rounds.forEach((round, index) => {
    if (rounds.length > 1)
      parts.push(`**Round ${index + 1}: ${STATUS_LABELS[round.status]}**`);
    const summary = cleanSummary(round.summary);
    if (summary) parts.push(summary);
    parts.push(...round.files.map(fileMarkdown));
  });
  if (report.note) parts.push(NOTES[report.note]);
  return parts.join("\n\n");
}
