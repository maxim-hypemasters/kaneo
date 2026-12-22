import { describe, expect, it } from "vite-plus/test";
import { CHAT_RULES, messagesBlock } from "../chat/chat-prompts";
import type { RunContext } from "../kaneo/client";
import { buildAskPrompt } from "./build-ask-prompt";

const NONCE = "0123456789abcdef";
const messages = [{ id: "m1", author: "Mo", body: "Where is login handled?" }];

const context: RunContext = {
  task: {
    id: "t1",
    ticketId: "HUB-7",
    type: "bug",
    title: "Login fails",
    description: "Steps: open /login",
    priority: "high",
    status: "To Do",
    labels: ["auth"],
    url: "http://kaneo/task/t1",
  },
  comments: [{ author: "Ada", content: "Only on Firefox", createdAt: "x" }],
  clarifications: [{ question: "Which version?", answer: "ESR" }],
  relatedTasks: [],
  project: {
    name: "Hub",
    repository: "acme/app",
    baseBranch: "main",
    targetBranch: "main",
    instructions: "Run pnpm test.",
  },
  branchName: "hub-7",
  resultSchema: null,
  planning: null,
  testCases: null,
  chat: {
    followUp: false,
    restarted: false,
    seed: [{ role: "person", author: "Ada", text: "Is it the form?" }],
    previous: null,
  },
};

describe("buildAskPrompt", () => {
  it("carries the task, the thread, the rules, and the messages last", () => {
    const prompt = buildAskPrompt(context, {
      messages,
      hasCode: true,
      nonce: NONCE,
    });
    for (const part of [
      'the project "Hub"',
      "HUB-7 (bug)",
      "Steps: open /login",
      "Q: Which version?",
      "Ada: <<<",
      "The repository acme/app (branch main) is checked out",
      `[thread ${NONCE}] person Ada:\nIs it the form?`,
      CHAT_RULES,
      "only read: create, change or delete no files",
      "changes are made when the task is shipped",
      "Reply concisely, in Markdown.",
    ])
      expect(prompt).toContain(part);
    expect(prompt.endsWith(`\n\n${messagesBlock(messages, NONCE)}`)).toBe(true);
  });

  it("answers from the task alone without code", () => {
    expect(buildAskPrompt(context, { messages, hasCode: false })).toContain(
      "No repository is available, so answer from the task alone.",
    );
  });

  it("answers what the thread left open when no new message came", () => {
    expect(
      buildAskPrompt(
        { ...context, chat: { ...context.chat!, restarted: true } },
        { messages: [], hasCode: true },
      ),
    ).toMatch(
      /No new message came in: answer the person entries at the end of the thread that have no answer yet\.$/,
    );
  });

  it("leaves the thread out when HypeHub sends none", () => {
    const { chat: _chat, ...withoutChat } = context;
    expect(
      buildAskPrompt(withoutChat, { messages, hasCode: true, nonce: NONCE }),
    ).not.toContain("[thread");
  });
});
