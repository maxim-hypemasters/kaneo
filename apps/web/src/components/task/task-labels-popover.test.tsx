import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type Task from "@/types/task";
import TaskLabelsPopover from "./task-labels-popover";

const permissions = vi.hoisted(() => ({ labels: true, types: [""] }));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/hooks/use-workspace-permission", () => ({
  useWorkspacePermission: () => ({
    canUpdateLabels: () => permissions.labels,
    canWorkItem: (type: string, action: string) =>
      action === "update" && permissions.types.includes(type),
  }),
}));

afterEach(cleanup);

describe("TaskLabelsPopover", () => {
  it.each([
    { type: "bug", labels: true, types: ["bug"], opens: true },
    { type: "bug", labels: true, types: ["task", "feature"], opens: false },
    { type: "bug", labels: false, types: ["bug"], opens: false },
    { type: "task", labels: true, types: ["bug"], opens: false },
  ])(
    "on a $type with update on $types (labels: $labels) opens: $opens",
    ({ type, labels, types, opens }) => {
      Object.assign(permissions, { labels, types });
      render(
        <TaskLabelsPopover
          task={{ id: "item", projectId: "project", type } as Task}
          workspaceId="workspace"
        >
          <button type="button">Labels</button>
        </TaskLabelsPopover>,
      );
      const trigger = screen.getByRole("button", { name: "Labels" });
      expect(trigger.hasAttribute("aria-haspopup")).toBe(opens);
    },
  );
});
