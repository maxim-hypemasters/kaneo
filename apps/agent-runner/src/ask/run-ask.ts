import {
  type Conversation,
  hermesControl,
  startConversation,
} from "../chat/converse";
import { takeMessages } from "../chat/take-messages";
import type { FailureCode, RunClaim } from "../kaneo/client";
import { startRunSession } from "../loop/run-session";
import { withProjectInstructions } from "../redact";
import { prepareRunDir, removeRunDir } from "../repo/run-dir";
import { runWorkId } from "../repo/work-paths";
import type { RunDeps } from "../run-deps";
import { buildAskPrompt } from "./build-ask-prompt";
import { checkoutBaseBranch } from "./checkout-base-branch";

/**
 * Answers people's chat messages about a task from the task and the code,
 * read-only like a readiness check: file tools that may write only to the
 * run's scratch directory, no terminal and no web, on the base branch.
 * Messages that come while Hermes answers reach him as they do in a Ship.
 * The ask completes once he answered and no message waits; with none to
 * answer, it completes at once, without Hermes. Hermes is ended before the
 * run's end is reported.
 */
export async function runAsk(deps: RunDeps, claim: RunClaim) {
  const { config, kaneo } = deps;
  const { run, context } = claim;
  const chat = context.chat;
  if (!chat) {
    await kaneo.fail(run, {
      code: "internal",
      message: "HypeHub sent an ask without its chat",
    });
    return;
  }
  const workId = runWorkId(run);
  // Everyone who reads the task reads the thread; the project's
  // instructions are for Hermes alone.
  const redact = withProjectInstructions(
    deps.redact,
    context.project.instructions,
  );
  const session = startRunSession(kaneo, run, {
    timeoutMs: config.askTimeoutMs,
    redact,
    shutdown: deps.shutdown,
    log: deps.log,
  });
  let conversation: Conversation | null = null;
  const fail = async (code: FailureCode, message: string) => {
    await conversation?.end();
    await session.flushThread();
    await kaneo.fail(run, { code, message: redact(message).slice(0, 2000) });
  };
  try {
    const messages = await takeMessages(kaneo, run, {
      deadline: session.deadline,
      signal: session.signal,
    });
    // An earlier attempt that took the messages left them in the thread,
    // so a restarted ask answers what the thread left open.
    if (!messages.length && !chat.restarted) {
      await kaneo.completeAsk(run);
      return;
    }
    const paths = await prepareRunDir(config, workId);
    const { cwd, hasCode } = await checkoutBaseBranch(deps, {
      claim,
      session,
      redact,
    });
    conversation = startConversation({
      kaneo,
      run,
      session,
      redact,
      log: deps.log,
      kind: "ask",
      timeoutMs: config.askTimeoutMs,
      hermes: {
        cwd,
        hermesHome: paths.hermes,
        toolsets: config.askToolsets,
        maxTurns: config.askMaxTurns,
        yolo: false,
        writeRoot: paths.scratch,
      },
      control: hermesControl(config),
    });
    const outcome = await conversation.start(
      buildAskPrompt(context, { messages, hasCode }),
    );
    await conversation.end();
    if (await session.reportStop()) return;
    if (!outcome.answered) {
      await fail(
        "agent_failed",
        `Hermes didn't answer: ${outcome.error ?? "he didn't finish"}`,
      );
      return;
    }
    await session.flushThread();
    await kaneo.completeAsk(run);
  } catch (error) {
    await conversation?.end();
    if (!(await session.reportStop()))
      await fail("internal", (error as Error).message).catch(() => {});
  } finally {
    await conversation?.end();
    await session.end();
    await removeRunDir(config, workId);
  }
}
