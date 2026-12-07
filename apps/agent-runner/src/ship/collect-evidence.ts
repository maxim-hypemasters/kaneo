import path from "node:path";
import type { HermesUser } from "../isolation/hermes-user";
import { readUntrustedFile } from "../isolation/read-untrusted-file";
import type { TestCaseReport } from "../kaneo/client";
import type { Redact } from "../redact";
import type { TestRound } from "./parse-test-results";

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);
const TEXT_EXTENSIONS = new Set([".txt", ".log", ".md"]);
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const TEXT_MAX_BYTES = 256 * 1024;
// What Kaneo takes in one report.
const REPORT_MAX_FILES = 8;
const REPORT_MAX_BYTES = 15 * 1024 * 1024;
const SUMMARY_MAX_CHARS = 2000;

export type ReportRound = TestCaseReport["rounds"][number];
type EvidenceFile = ReportRound["evidence"][number];
type EvidenceType = EvidenceFile["contentType"];

const startsWith = (bytes: Buffer, signature: number[], offset = 0) =>
  signature.every((byte, index) => bytes[offset + index] === byte);

// Kaneo checks the same signatures (evidence-matches-type.ts in the API),
// since an image shows inline in the report; the runner image builds only
// this package's source.
function imageType(bytes: Buffer): EvidenceType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  )
    return "image/webp";
  return null;
}

async function readEvidence(
  dir: string,
  name: string,
  owner: HermesUser | null,
  redact: Redact,
): Promise<{ contentType: EvidenceType; bytes: Buffer } | null> {
  const extension = path.extname(name).toLowerCase();
  if (IMAGE_EXTENSIONS.has(extension)) {
    const { bytes } = await readUntrustedFile(dir, name, owner, {
      maxBytes: IMAGE_MAX_BYTES,
    });
    const contentType = imageType(bytes);
    return contentType ? { contentType, bytes } : null;
  }
  if (!TEXT_EXTENSIONS.has(extension)) return null;
  const { bytes, truncated } = await readUntrustedFile(dir, name, owner, {
    maxBytes: TEXT_MAX_BYTES,
    tail: true,
  });
  if (bytes.includes(0)) return null;
  let text = bytes.toString("utf8");
  // A cut may fall inside a secret, which the redactor would then miss.
  if (truncated)
    text = `[earlier output cut]\n${text.slice(text.indexOf("\n") + 1)}`;
  return { contentType: "text/plain", bytes: Buffer.from(redact(text)) };
}

/**
 * One test case's rounds as Kaneo takes them, with the evidence files Hermes
 * listed, read from that test case's evidence directory. A file that is
 * missing, unsafe, of another type or over the limits is left out, and its
 * round's summary names it.
 */
export async function collectEvidence(options: {
  evidenceDir: string;
  testCaseId: string;
  owner: HermesUser | null;
  redact: Redact;
  rounds: TestRound[];
}): Promise<ReportRound[]> {
  const dir = path.join(options.evidenceDir, options.testCaseId);
  let files = 0;
  let bytes = 0;
  const rounds: ReportRound[] = [];
  for (const round of options.rounds) {
    const evidence: EvidenceFile[] = [];
    const left: string[] = [];
    for (const name of round.evidence) {
      const file =
        files < REPORT_MAX_FILES
          ? await readEvidence(dir, name, options.owner, options.redact).catch(
              () => null,
            )
          : null;
      if (!file || bytes + file.bytes.length > REPORT_MAX_BYTES) {
        left.push(name);
        continue;
      }
      files += 1;
      bytes += file.bytes.length;
      evidence.push({
        filename: name,
        contentType: file.contentType,
        data: file.bytes.toString("base64"),
      });
    }
    const note = left.length
      ? `\n\nNot attached: ${left.map((name) => `\`${name}\``).join(", ")}.`
      : "";
    rounds.push({
      status: round.status,
      summary: round.summary.slice(0, SUMMARY_MAX_CHARS - note.length) + note,
      evidence,
    });
  }
  return rounds;
}
