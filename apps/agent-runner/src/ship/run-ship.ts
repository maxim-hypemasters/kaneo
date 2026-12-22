import { buildReplyPrompt } from "../chat/chat-prompts";
import {
  type Conversation,
  hermesControl,
  startConversation,
} from "../chat/converse";
import { type HermesOutcome, runHermes } from "../hermes/run-hermes";
import type { FailureCode, QuestionInput, RunClaim } from "../kaneo/client";
import { startRunSession } from "../loop/run-session";
import { GitHubAuthError } from "../github/github-tokens";
import { CommandError } from "../process/run-command";
import { withProjectInstructions } from "../redact";
import { bundleHermesWork } from "../repo/bundle-hermes-work";
import type { BranchState } from "../repo/branch-state";
import { prepareCheckout } from "../repo/prepare-checkout";
import { preparePushRepo, pushBranch } from "../repo/push-repo";
import { prepareRunDir, removeRunDir } from "../repo/run-dir";
import { runWorkId } from "../repo/work-paths";
import type { RunDeps } from "../run-deps";
import { startPullRequestText } from "../start/start-pull-request-body";
import { awaitReply } from "./await-reply";
import { buildShipPrompt, shipReplyEnding } from "./build-ship-prompt";
import { markPullRequestReady } from "./mark-pull-request-ready";
import { openPullRequest } from "./open-pull-request";
import { parseNeedsInput } from "./parse-needs-input";
import { latestTestResults, parseTestResults } from "./parse-test-results";
import { pullRequestBody } from "./pull-request-body";
import { reportTestCases } from "./report-test-cases";
import { testResultsLine } from "./test-results-line";

const BRANCH_STEP: Record<BranchState, (branch: string) => string> = {
  new: (branch) => `Working on new branch ${branch}`,
  empty: (branch) => `Working on branch ${branch}, which has no work yet`,
  continued: (branch) => `Continuing branch ${branch}`,
};

/**
 * Has Hermes implement the task on its branch, then pushes and opens the
 * pull request itself. Hermes never holds the GitHub token: the runner takes
 * its commits as a bundle and pushes from a copy of the repository of its
 * own. A chat run writes the task's thread as it goes, delivers people's
 * messages to Hermes while he works, and waits for a reply to his questions;
 * it reports the test results of all his replies, the latest of each, and
 * a follow-up to a pull request that changed nothing reports so without
 * pushing. A stopped run ends Hermes before it reports the stop.
 */
export async function runShip(deps: RunDeps, claim: RunClaim) {
  const { config, kaneo } = deps;
  const { run, context } = claim;
  const workId = runWorkId(run);
  const repository = context.project.repository;
  // The release branch while the task's release is frozen.
  const baseBranch = context.project.targetBranch;
  const branch = context.branchName;
  if (!repository || !config.github || branch === baseBranch) {
    await kaneo.fail(run, {
      code: "git_failed",
      message: !repository
        ? "The project has no repository"
        : !config.github
          ? "The runner has no GitHub credentials"
          : "The branch name equals the base branch",
    });
    return;
  }

  const chat = context.chat ?? null;
  // Everyone who reads the task reads a chat run's thread; the project's
  // instructions are for Hermes alone.
  const redact = chat
    ? withProjectInstructions(deps.redact, context.project.instructions)
    : deps.redact;
  const session = startRunSession(kaneo, run, {
    timeoutMs: config.shipTimeoutMs,
    redact,
    shutdown: deps.shutdown,
    log: deps.log,
  });
  const step = (message: string) =>
    chat
      ? session.transcript.push({
          kind: "system",
          body: message,
          system: { code: "step" },
        })
      : session.events.push("step", message);
  let conversation: Conversation | null = null;
  // Hermes is ended before the run's end is reported, so nothing of his
  // goes on after it.
  const fail = async (
    code: FailureCode,
    message: string,
    questions?: QuestionInput[],
  ) => {
    await conversation?.end();
    await session.flushThread();
    await kaneo.fail(run, {
      code,
      message: message.slice(0, 2000),
      ...(questions ? { questions } : {}),
    });
  };
  const reportStop = async () => {
    if (!session.stopReason()) return false;
    await conversation?.end();
    return session.reportStop();
  };
  // Asked for at each step: a GitHub App's token can expire during a long run.
  const writeToken = async () => {
    const token = await deps.github(repository, "write", session.signal);
    if (!token)
      throw new GitHubAuthError("The runner has no GitHub credentials");
    return token;
  };
  try {
    step(`Preparing ${repository} from ${baseBranch}`);
    const paths = await prepareRunDir(config, workId);
    // Write access, checked before Hermes spends a run on work it can't push.
    const checkout = await prepareCheckout(config, {
      runId: workId,
      repository,
      baseBranch,
      branch,
      token: await writeToken(),
      signal: session.signal,
    });
    step(BRANCH_STEP[checkout.branchState](branch));

    const hermes = {
      cwd: checkout.dir,
      hermesHome: paths.hermes,
      toolsets: config.shipToolsets,
      maxTurns: config.shipMaxTurns,
      yolo: true,
      writeRoot: paths.root,
    };
    const promptOptions = {
      branch,
      branchState: checkout.branchState,
      evidenceDir: paths.evidence,
      chromiumPath: config.chromiumPath,
    };
    let outcome: HermesOutcome;
    if (chat) {
      conversation = startConversation({
        kaneo,
        run,
        session,
        redact,
        log: deps.log,
        kind: "ship",
        timeoutMs: config.shipTimeoutMs,
        hermes,
        control: hermesControl(config),
        ending: shipReplyEnding(context),
      });
      const messages = await conversation.take();
      outcome = await conversation.start(
        buildShipPrompt(context, { ...promptOptions, messages }),
      );
    } else
      outcome = await runHermes(config, {
        prompt: buildShipPrompt(context, promptOptions),
        ...hermes,
        signal: session.signal,
        redact,
        onEvent: (event) => session.events.push(event.kind, event.message),
      });

    const testCaseIds = new Set(
      context.testCases?.cases.map((item) => item.id),
    );
    // The summary and questions come from the last reply; test results from
    // every reply of the run, since one that answered a message may not
    // repeat them.
    const read = (ending: HermesOutcome) => {
      const replies = conversation?.outcomes() ?? [ending];
      const { text } = parseTestResults(redact(ending.text), testCaseIds);
      const results = latestTestResults(
        replies.map(
          (reply) => parseTestResults(redact(reply.text), testCaseIds).results,
        ),
      );
      return { checked: { text, results }, ...parseNeedsInput(text) };
    };
    let answer = read(outcome);
    // A reply in the chat continues Hermes's work as he left it.
    while (conversation && answer.questions.length) {
      const reply = await awaitReply({
        kaneo,
        run,
        session,
        conversation,
        waitMs: config.shipReplyWaitMs,
      });
      if (!reply) break;
      outcome = await conversation.resume(
        buildReplyPrompt(reply, { ending: shipReplyEnding(context) }),
      );
      answer = read(outcome);
    }
    if (await reportStop()) return;

    const { checked, summary, questions } = answer;
    if (questions.length) {
      await fail(
        "needs_input",
        summary || "Hermes needs decisions to continue",
        questions,
      );
      return;
    }
    if (!outcome.finished) {
      // What Hermes left is unfinished work, so none of it leaves the runner.
      const why = redact(outcome.error ?? "Hermes didn't finish");
      deps.log(`Ship ${run.id} pushed nothing: ${why}`);
      await fail(
        "agent_failed",
        `Hermes didn't finish, so nothing was pushed: ${why}`,
      );
      return;
    }
    if (conversation) {
      // Messages sent from here on wait for the next run.
      session.transcript.push({
        kind: "system",
        body: "",
        system: { code: "finishing" },
      });
      conversation.stopTaking();
      await conversation.end();
      await session.transcript.flush();
    }

    const title = `${context.task.ticketId}: ${context.task.title}`;
    const bundle = await bundleHermesWork(config, {
      paths,
      startSha: checkout.startSha,
      message: title,
      signal: session.signal,
    });
    // A follow-up to a pull request that changed nothing only replied, so
    // nothing is pushed, linked or reported. Without a pull request yet, the
    // branch's work goes through the push like a first Ship's.
    if (chat?.followUp && chat.previous?.prUrl && !bundle) {
      await session.flushThread();
      await kaneo.shipResult(run, {
        pushed: false,
        branch,
        summary: summary.slice(0, 7800),
      });
      return;
    }
    const work = await preparePushRepo(config, {
      repository,
      paths,
      baseBranch,
      startSha: checkout.startSha,
      bundle,
      signal: session.signal,
    });
    if (!work.onStart) {
      await fail(
        "git_failed",
        `Hermes rewrote the history of ${branch}; the runner only pushes new commits on top of it`,
      );
      return;
    }
    // Against the base, not the start: an earlier run may have pushed the
    // work and stopped before its pull request was opened. An empty Start
    // commit is not work.
    if (!work.changed) {
      await fail("no_changes", summary || "Hermes made no changes");
      return;
    }

    if (work.ahead) {
      if (await reportStop()) return;
      step(
        `Pushing ${work.ahead} commit${work.ahead === 1 ? "" : "s"} to ${branch}`,
      );
      await pushBranch(config, {
        repository,
        paths,
        branch,
        token: await writeToken(),
        signal: session.signal,
      });
    } else step(`${branch} already has the work`);

    if (await reportStop()) return;
    step("Opening the pull request");
    const resultsLine = testResultsLine(checked.results);
    const withResults = (text: string) =>
      [text, resultsLine].filter(Boolean).join("\n\n");
    const body = pullRequestBody(context, withResults(summary));
    const prToken = await writeToken();
    const pullRequest = await openPullRequest(config, {
      repository,
      baseBranch,
      branch,
      title,
      body,
      token: prToken,
      signal: session.signal,
    });
    await markPullRequestReady(config, {
      pullRequest,
      body,
      startText: startPullRequestText(context),
      token: prToken,
      signal: session.signal,
      step,
    });
    if (await reportStop()) return;

    // Kaneo takes reports only while the run is going, so before its result.
    const reports = checked.results.length;
    if (reports) {
      step(`Reporting ${reports} test case result${reports === 1 ? "" : "s"}`);
      await reportTestCases({ ...deps, redact }, run, {
        results: checked.results,
        pullRequest: { url: pullRequest.url, branch },
        evidenceDir: paths.evidence,
        owner: config.hermesUser,
        stopped: () => session.stopReason() !== null,
      });
      if (await reportStop()) return;
    } else if (context.testCases?.cases.length)
      step("Hermes reported no test case results");
    await session.events.flush();
    await session.flushThread();
    await kaneo.shipResult(run, {
      prUrl: pullRequest.url,
      branch,
      // Cut before the counts go on, so a long summary keeps them.
      summary: withResults(summary.slice(0, 7800)),
    });
  } catch (error) {
    if (!(await reportStop()))
      await fail(
        error instanceof CommandError || error instanceof GitHubAuthError
          ? "git_failed"
          : "internal",
        redact((error as Error).message),
      ).catch(() => {});
  } finally {
    await conversation?.end();
    await session.end();
    await removeRunDir(config, workId);
  }
}
