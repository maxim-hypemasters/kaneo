import { describe, expect, it } from "vite-plus/test";
import { droppedMessage, personEntry, queuedMessage } from "./chat-fixtures";
import { outgoingMessages } from "./outgoing-messages";

const viewer = { id: "user-1", name: "Ada" };
const send = (clientId: string, retryOf?: string) => ({
  body: `Message ${clientId}`,
  clientId,
  ...(retryOf ? { retryOf } : {}),
});

describe("outgoingMessages", () => {
  it("lists waiting and dropped messages, then sends on their way", () => {
    const outgoing = outgoingMessages({
      messages: [queuedMessage("m1"), droppedMessage("m2")],
      entries: [],
      sends: [send("c3")],
      viewer,
    });

    expect(outgoing.map(({ state, key }) => ({ state, key }))).toEqual([
      { state: "waiting", key: "client-m1" },
      { state: "dropped", key: "client-m2" },
      { state: "sending", key: "c3" },
    ]);
    expect(outgoing[2]).toMatchObject({ body: "Message c3", author: "Ada" });
  });

  it("drops a send once the thread lists it as a message or an entry", () => {
    const outgoing = outgoingMessages({
      messages: [queuedMessage("m1", { clientId: "c1" })],
      entries: [personEntry(7, "Message c2", "c2")],
      sends: [send("c1"), send("c2"), send("c3")],
      viewer,
    });

    expect(outgoing.map((message) => message.key)).toEqual(["c1", "c3"]);
    expect(outgoing[0].state).toBe("waiting");
  });

  it("shows a message Hermes already took only as its entry", () => {
    const outgoing = outgoingMessages({
      messages: [
        queuedMessage("m1", { clientId: "c1" }),
        // Same clientId, another author: a different message.
        queuedMessage("m2", {
          clientId: "c2",
          author: { id: "user-3", name: "Lin" },
        }),
      ],
      entries: [
        {
          ...personEntry(7, "Message c1", "c1"),
          author: { id: "user-1", name: "Ada" },
        },
        personEntry(8, "Message c2", "c2"),
      ],
      sends: [],
      viewer,
    });

    expect(outgoing.map((message) => message.key)).toEqual(["c2"]);
  });

  it("hides a dropped message while it is sent again", () => {
    const outgoing = outgoingMessages({
      messages: [droppedMessage("m1"), droppedMessage("m2")],
      entries: [],
      sends: [send("retry-m1", "m1")],
      viewer,
    });

    expect(outgoing.map((message) => message.key)).toEqual([
      "client-m2",
      "retry-m1",
    ]);
  });

  it("lets only its author send a dropped message again", () => {
    const outgoing = outgoingMessages({
      messages: [
        droppedMessage("m1"),
        droppedMessage("m2", { author: { id: "user-2", name: "Grace" } }),
        droppedMessage("m3", { author: null }),
      ],
      entries: [],
      sends: [],
      viewer,
    });

    expect(
      outgoing.map((message) =>
        message.state === "dropped" ? [message.author, message.own] : null,
      ),
    ).toEqual([
      ["Ada", true],
      ["Grace", false],
      [null, false],
    ]);
  });

  it("leaves out a message the thread lists as delivered", () => {
    expect(
      outgoingMessages({
        messages: [queuedMessage("m1", { status: "delivered" })],
        entries: [],
        sends: [],
        viewer: null,
      }),
    ).toEqual([]);
  });
});
