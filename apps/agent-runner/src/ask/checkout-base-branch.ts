import type { RunClaim } from "../kaneo/client";
import type { RunSession } from "../loop/run-session";
import type { Redact } from "../redact";
import { prepareCheckout } from "../repo/prepare-checkout";
import { runPaths, runWorkId } from "../repo/work-paths";
import type { RunDeps } from "../run-deps";

/**
 * The code an ask reads, checked out as a readiness check's: the base
 * branch, with a read token if one can be had, since a public repository
 * clones without one. Without a repository, or when the checkout fails,
 * Hermes answers from the task alone, in the run's scratch directory.
 */
export async function checkoutBaseBranch(
  deps: Pick<RunDeps, "config" | "github" | "log">,
  input: {
    claim: RunClaim;
    session: Pick<RunSession, "signal" | "stopReason">;
    redact: Redact;
  },
): Promise<{ cwd: string; hasCode: boolean }> {
  const { run, context } = input.claim;
  const { session, redact } = input;
  const workId = runWorkId(run);
  const scratch = runPaths(deps.config.workDir, workId).scratch;
  const repository = context.project.repository;
  if (!repository) return { cwd: scratch, hasCode: false };
  try {
    const token = await deps
      .github(repository, "read", session.signal)
      .catch((error: Error) => {
        if (session.stopReason()) throw error;
        deps.log(`No GitHub token for ${repository}: ${redact(error.message)}`);
        return null;
      });
    const checkout = await prepareCheckout(deps.config, {
      runId: workId,
      repository,
      baseBranch: context.project.baseBranch,
      token,
      signal: session.signal,
    });
    return { cwd: checkout.dir, hasCode: true };
  } catch (error) {
    // A clone the session's stop killed is not a reason to go on without code.
    if (session.stopReason()) throw error;
    deps.log(
      `Answering ${run.id} without code: ${redact((error as Error).message)}`,
    );
    return { cwd: scratch, hasCode: false };
  }
}
