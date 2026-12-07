import type { HermesUser } from "../isolation/hermes-user";
import { KaneoError, type KaneoClient, type RunRef } from "../kaneo/client";
import type { Redact } from "../redact";
import { collectEvidence, type ReportRound } from "./collect-evidence";
import type { TestResult } from "./parse-test-results";

const SUMMARY_MAX_CHARS = 2000;

// The report again without its files, each round naming the ones it had.
function withoutEvidence(rounds: ReportRound[]): ReportRound[] {
  return rounds.map((round) => {
    if (!round.evidence.length) return round;
    const names = round.evidence.map((file) => `\`${file.filename}\``);
    const note = `\n\nNot attached, too large to send: ${names.join(", ")}.`;
    return {
      ...round,
      summary: round.summary.slice(0, SUMMARY_MAX_CHARS - note.length) + note,
      evidence: [],
    };
  });
}

/**
 * Sends Kaneo one report per checked test case, with the evidence Hermes
 * saved for it. The pull request is open by then, so a report Kaneo refuses
 * is logged and skipped rather than failing the Ship. Only a run that is no
 * longer this runner's stops the reports.
 */
export async function reportTestCases(
  deps: { kaneo: KaneoClient; redact: Redact; log: (message: string) => void },
  run: RunRef,
  options: {
    results: TestResult[];
    pullRequest: { url: string; branch: string };
    evidenceDir: string;
    owner: HermesUser | null;
    stopped: () => boolean;
  },
) {
  for (const result of options.results) {
    if (options.stopped()) return;
    try {
      const rounds = await collectEvidence({
        evidenceDir: options.evidenceDir,
        testCaseId: result.id,
        owner: options.owner,
        redact: deps.redact,
        rounds: result.rounds,
      });
      const report = {
        pullRequestUrl: options.pullRequest.url,
        branch: options.pullRequest.branch,
        rounds,
      };
      await deps.kaneo
        .testCaseReport(run, result.id, report)
        .catch((error: unknown) => {
          // Kaneo's image takes the largest report, but a proxy in front of
          // it may not. The report then goes up without its files.
          if (!(error instanceof KaneoError && error.status === 413))
            throw error;
          return deps.kaneo.testCaseReport(run, result.id, {
            ...report,
            rounds: withoutEvidence(rounds),
          });
        });
    } catch (error) {
      const why = deps.redact((error as Error).message);
      deps.log(`Ship ${run.id} couldn't report test case ${result.id}: ${why}`);
      if (
        error instanceof KaneoError &&
        (error.status === 401 || error.status === 409)
      )
        return;
    }
  }
}
