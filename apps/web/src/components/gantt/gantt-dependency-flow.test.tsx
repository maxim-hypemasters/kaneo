vi.mock("@/components/scheduling/use-project-schedule", () => ({
  useGetProjectSchedule: () => ({
    data: undefined,
    isPending: false,
    isError: false,
  }),
}));
vi.mock("@/hooks/queries/milestone/use-get-project-milestones", () => {
  const data: never[] = [];
  return {
    useGetProjectMilestones: () => ({
      data,
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    }),
  };
});
vi.mock("@tanstack/react-query", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";

const m = vi.hoisted(() => ({
  component: (() => null) as ComponentType,
  navigate: vi.fn(),
  update: vi.fn(),
  assign: vi.fn(),
  toastError: vi.fn(),
  project: null as unknown,
  groupBy: "none",
  compactRows: false,
  refuse: null as string | null,
  relations: [] as {
    id: string;
    sourceTaskId: string;
    targetTaskId: string;
    relationType: string;
  }[],
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: ComponentType }) => {
    m.component = options.component;
    return {
      useParams: () => ({ projectId: "project", workspaceId: "workspace" }),
      useSearch: () => ({}),
    };
  },
  useNavigate: () => m.navigate,
}));
vi.mock("@/components/common/project-layout", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/page-title", () => ({ default: () => null }));
vi.mock("@/components/task/task-details-sheet", () => ({
  default: () => null,
}));
vi.mock("@/hooks/queries/task/use-get-tasks", () => ({
  useGetTasks: () => ({ data: m.project, isSuccess: true }),
}));
vi.mock("@/hooks/queries/task-relation/use-get-project-task-relations", () => ({
  default: () => ({ data: m.relations }),
}));
vi.mock("@/fetchers/task/move-task-schedule", () => ({ default: m.update }));
vi.mock("@/hooks/mutations/task/use-update-task-assignee", () => ({
  useUpdateTaskAssignee: () => ({ mutateAsync: m.assign }),
}));
vi.mock("@/hooks/mutations/task/use-update-task-feature", () => ({
  useUpdateTaskFeature: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/hooks/use-workspace-permission", () => ({
  useWorkspacePermission: () => ({
    canAssignTasks: () => true,
    canUpdateProjects: () => true,
    canUpdateTasks: () => true,
    canUpdateBugs: () => true,
    canUpdateMilestones: () => true,
    canWorkItem: () => true,
  }),
}));
vi.mock("@/hooks/queries/workspace-users/use-get-project-members", () => ({
  default: () => ({ data: [], isSuccess: true }),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/store/user-preferences", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/store/user-preferences")>()),
  useUserPreferencesStore: (
    selector: (state: {
      weekStartsOn: number;
      ganttGroupBy: string;
      ganttCompactRows: boolean;
    }) => unknown,
  ) =>
    selector({
      weekStartsOn: 1,
      ganttGroupBy: m.groupBy,
      ganttCompactRows: m.compactRows,
    }),
}));
vi.mock("@/lib/i18n/domain", () => ({
  getStatusLabel: (status: string) => status,
  getPriorityLabel: (priority: string) => priority,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      const detail = options?.title ?? options?.count;
      return detail === undefined ? key : `${key}:${String(detail)}`;
    },
  }),
  initReactI18next: { type: "3rdParty", init: vi.fn() },
}));
vi.mock("@/lib/toast", () => ({ toast: { error: m.toastError } }));
// `m.refuse` names a task whose assignee is away on any new dates.
vi.mock("@/components/gantt/away/use-gantt-away", () => ({
  useGanttAway: () => ({
    runsFor: () => [],
    barFor: () => undefined,
    refusal: (task: { id: string }) =>
      task.id === m.refuse ? { name: "Ann", date: "Sep 5" } : null,
    isError: false,
    retry: vi.fn(),
  }),
}));
vi.mock("@/hooks/queries/task/use-description-matches", () => ({
  useDescriptionMatches: () => ({
    ids: new Set<string>(),
    isLoading: false,
    isError: false,
  }),
}));
vi.mock("@/components/project/task-filters/use-task-filter-options", () => ({
  useTaskFilterOptions: () => ({
    members: [],
    labels: [],
    customFields: [],
    usedCustomFieldValues: {},
    releases: [],
    releasesLoading: false,
  }),
}));
vi.mock("@/hooks/queries/release/use-get-releases", () => {
  const noReleases = { data: [], isPending: false };
  return { useGetReleases: () => noReleases };
});
const noCustomFieldValues = () => [];
vi.mock(
  "@/hooks/queries/custom-field/use-get-all-custom-field-values-by-project",
  () => ({
    default: () => ({ getValuesForTask: noCustomFieldValues }),
  }),
);

await import("@/routes/_layout/_authenticated/dashboard/workspace/$workspaceId/project/$projectId/gantt");

class TestPointerEvent extends MouseEvent {
  pointerType: string;
  pointerId: number;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? "mouse";
    this.pointerId = init.pointerId ?? 1;
  }
}

function task(id: string, startDate: string | null, dueDate: string) {
  return {
    id,
    projectId: "project",
    title: id,
    number: 1,
    status: "to-do",
    startDate,
    dueDate,
    description: "",
    labels: [],
    priority: "low",
    position: 1,
    createdAt: "2026-01-01T00:00:00.000Z",
    userId: null as string | null,
    assigneeId: null as string | null,
    assigneeName: null as string | null,
    assigneeImage: null,
  };
}

function show() {
  const Component = m.component;
  return render(<Component />);
}

const bar = (title: string) =>
  screen.getByRole("button", {
    name: `tasks:gantt.taskAriaLabelMovable:${title}`,
  });
const day = (month: number, date: number) => new Date(2026, month - 1, date);
// 44px day columns (see the clientWidth stub), so dx 88 is two days.
function dragBy(target: HTMLElement, dx: number) {
  startDrag(target, dx);
  fireEvent.pointerUp(window, { clientX: 500 + dx, clientY: 300 });
}

function startDrag(target: HTMLElement, dx: number) {
  fireEvent.pointerDown(target, { button: 0, clientX: 500, clientY: 300 });
  fireEvent.pointerMove(window, {
    clientX: 500 + dx,
    clientY: 300,
    buttons: 1,
  });
}

function setTasks(...tasks: ReturnType<typeof task>[]) {
  m.project = {
    name: "Project",
    slug: "PROJ",
    columns: [{ id: "col", tasks }],
    plannedTasks: [],
    archivedTasks: [],
  };
}

const blocks = (sourceTaskId: string, targetTaskId: string) => ({
  id: `${sourceTaskId}->${targetTaskId}`,
  sourceTaskId,
  targetTaskId,
  relationType: "blocks",
});

const linePaths = () =>
  screen
    .getByTestId("gantt-dependency-lines")
    .querySelectorAll<SVGPathElement>("path[marker-end]");

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 7, 31));
  m.groupBy = "none";
  m.compactRows = false;
  m.refuse = null;
  m.update.mockResolvedValue({});
  // Design blocks Build: Build may start on Sep 3, the day Design ends.
  setTasks(
    task("Design", "2026-09-01", "2026-09-03"),
    task("Build", "2026-09-03", "2026-09-05"),
    task("Ship", "2026-09-07", "2026-09-08"),
  );
  m.relations = [
    {
      id: "r1",
      sourceTaskId: "Design",
      targetTaskId: "Build",
      relationType: "blocks",
    },
    {
      id: "r2",
      sourceTaskId: "Design",
      targetTaskId: "Ship",
      relationType: "related",
    },
  ];
  vi.stubGlobal("PointerEvent", TestPointerEvent);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      const days = /repeat\((\d+),/.exec(this.style.gridTemplateColumns);
      return days ? Number(days[1]) * 44 : 0;
    },
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
});

describe("Gantt dependencies", () => {
  it("draws an arrow for each blocks relation between rendered tasks", () => {
    show();

    const lines = screen.getByTestId("gantt-dependency-lines");
    // Only the blocks relation, not the related one.
    expect(lines.querySelectorAll("path[marker-end]")).toHaveLength(1);
    expect(lines.querySelector("path[data-broken]")).toBeNull();
  });

  it("fades a dragged bar's lines until it is dropped", () => {
    show();

    startDrag(bar("Build"), 88);
    expect(linePaths()[0]).toHaveAttribute("opacity", "0.25");

    fireEvent.pointerUp(window, { clientX: 588, clientY: 300 });
    expect(linePaths()[0]).not.toHaveAttribute("opacity");
  });

  it("dashes broken lines, so they don't rely on colour alone", () => {
    setTasks(
      task("Design", "2026-09-01", "2026-09-04"),
      task("Build", "2026-09-03", "2026-09-05"),
    );
    show();

    expect(linePaths()[0]).toHaveAttribute("data-broken");
    expect(linePaths()[0]).toHaveAttribute("stroke-dasharray", "4 3");
    // And in words, for screen readers.
    expect(bar("Build")).toHaveAccessibleDescription(
      "tasks:gantt.dependencies.startsBeforeBlocker:Design",
    );
    expect(bar("Design")).toHaveAccessibleDescription("Design");
  });

  it("shortens a task from its end handle, leaving its start alone", () => {
    show();
    const handle = bar("Design").parentElement!.querySelector<HTMLElement>(
      '[data-gantt-resize="end"]',
    )!;
    expect(handle).toHaveAccessibleName("tasks:gantt.resizeDue");

    dragBy(handle, -44);

    expect(m.update).toHaveBeenCalledTimes(1);
    // Exact: the span is taken as given, not laid out again from an estimate.
    expect(m.update).toHaveBeenCalledWith("Design", day(9, 1), day(9, 2), true);
  });

  describe("resizing into a dependency", () => {
    const endHandle = (title: string) =>
      bar(title).parentElement!.querySelector<HTMLElement>(
        '[data-gantt-resize="end"]',
      )!;

    it("saves the resize at once, then advises moving the related tasks", async () => {
      show();

      // Design now ends Sep 5, two days after Build starts.
      dragBy(endHandle("Design"), 88);

      expect(m.update).toHaveBeenCalledTimes(1);
      expect(m.update).toHaveBeenCalledWith(
        "Design",
        day(9, 1),
        day(9, 5),
        true,
      );
      const dialog = screen.getByRole("alertdialog");
      expect(within(dialog).getByText("Build")).toBeInTheDocument();
      // Nothing is waiting, so there is nothing to cancel.
      expect(
        within(dialog).queryByRole("button", { name: "common:actions.cancel" }),
      ).toBeNull();

      fireEvent.click(
        within(dialog).getByRole("button", {
          name: "tasks:gantt.dependencies.moveRelated:1",
        }),
      );

      await waitFor(() => expect(m.update).toHaveBeenCalledTimes(2));
      // Build keeps its length and starts the day Design now ends; it is a
      // plain move, so planned work would be laid out again.
      expect(m.update).toHaveBeenNthCalledWith(
        2,
        "Build",
        day(9, 5),
        day(9, 7),
      );
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it.each([
      ["leaving the related tasks", "button"],
      ["pressing Escape", "escape"],
    ])(
      "keeps the resize when the advice is dismissed by %s",
      async (_, how) => {
        show();

        dragBy(endHandle("Design"), 88);
        const dialog = screen.getByRole("alertdialog");
        if (how === "button")
          fireEvent.click(
            within(dialog).getByRole("button", {
              name: "tasks:gantt.dependencies.leaveRelated",
            }),
          );
        else fireEvent.keyDown(dialog, { key: "Escape" });

        await waitFor(() =>
          expect(screen.queryByRole("alertdialog")).toBeNull(),
        );
        // Saved once, never undone, and Build stays where it was.
        expect(m.update).toHaveBeenCalledTimes(1);
        expect(
          screen.getAllByText("Sep 1, 2026 - Sep 5, 2026", { exact: false }),
        ).toHaveLength(1);
      },
    );

    it("keeps a drag alive when compact rows are packed again under it", () => {
      m.compactRows = true;
      // Kickoff leads the row that Design shares with it.
      setTasks(
        task("Kickoff", "2026-08-28", "2026-08-29"),
        task("Design", "2026-09-01", "2026-09-03"),
        task("Build", "2026-09-03", "2026-09-05"),
      );
      const view = show();
      const handle = endHandle("Design");
      expect(
        handle.closest("[data-gantt-track]")?.getAttribute("data-gantt-track"),
      ).toBe("0");

      startDrag(handle, 88);
      // A reload lands mid-drag and the row's first task is gone.
      setTasks(
        task("Design", "2026-09-01", "2026-09-03"),
        task("Build", "2026-09-03", "2026-09-05"),
      );
      const Component = m.component;
      view.rerender(<Component />);
      expect(handle.isConnected).toBe(true);
      fireEvent.pointerUp(window, { clientX: 588, clientY: 300 });

      expect(m.update).toHaveBeenCalledWith(
        "Design",
        day(9, 1),
        day(9, 5),
        true,
      );
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    });

    it("drops the advice when the resize fails to save", async () => {
      m.update.mockRejectedValueOnce(new Error("nope"));
      show();

      dragBy(endHandle("Design"), 88);

      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(m.update).toHaveBeenCalledTimes(1);
      expect(m.toastError).toHaveBeenCalledWith("nope");
    });
  });

  it("asks before breaking a dependency and can move the related tasks", async () => {
    show();

    dragBy(bar("Design"), 88);

    // Nothing is saved while the question is open.
    expect(m.update).not.toHaveBeenCalled();
    const dialog = screen.getByRole("alertdialog");
    expect(
      within(dialog).getByText("tasks:gantt.dependencies.title:1"),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("Build")).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", {
        name: "tasks:gantt.dependencies.moveRelated:1",
      }),
    );

    // Build waits for Design's save, so it never moves on its own.
    expect(m.update).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(2));
    expect(m.update).toHaveBeenNthCalledWith(1, "Design", day(9, 3), day(9, 5));
    // Build keeps its three days and starts the day Design now ends.
    expect(m.update).toHaveBeenNthCalledWith(2, "Build", day(9, 5), day(9, 7));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("moves nothing when a related task can't follow: its assignee is away", () => {
    m.refuse = "Build";
    show();

    dragBy(bar("Design"), 88);
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "tasks:gantt.dependencies.moveRelated:1",
      }),
    );

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(m.update).not.toHaveBeenCalled();
    expect(m.toastError).toHaveBeenCalledTimes(1);
    expect(m.toastError).toHaveBeenCalledWith("tasks:assigneeAway.title", {
      description: "tasks:gantt.away.relatedRefused:Build",
    });
  });

  it("can keep just this change, leaving the dependency broken", () => {
    show();

    dragBy(bar("Design"), 88);
    fireEvent.click(
      screen.getByRole("button", { name: "tasks:gantt.dependencies.moveOnly" }),
    );

    expect(m.update).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledWith("Design", day(9, 3), day(9, 5));
    expect(
      screen
        .getByTestId("gantt-dependency-lines")
        .querySelector("path[data-broken]"),
    ).not.toBeNull();
  });

  it("undoes the change when cancelled", () => {
    show();

    const datesShown = (text: string) =>
      screen.queryAllByText(text, { exact: false }).length;
    // Build already shows Sep 3 - Sep 5; while asking, Design is previewed
    // at its new dates too.
    dragBy(bar("Design"), 88);
    expect(datesShown("Sep 3, 2026 - Sep 5, 2026")).toBe(2);
    expect(datesShown("Sep 1, 2026 - Sep 3, 2026")).toBe(0);

    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.cancel" }),
    );

    expect(m.update).not.toHaveBeenCalled();
    expect(datesShown("Sep 3, 2026 - Sep 5, 2026")).toBe(1);
    expect(datesShown("Sep 1, 2026 - Sep 3, 2026")).toBe(1);
  });

  it("previews the bar at its new days while dragging and puts it back on Escape", () => {
    const { container } = show();
    const style = () =>
      container
        .querySelector('[data-gantt-row="Build"] [data-gantt-bar]')
        ?.getAttribute("style");
    const before = style();

    startDrag(bar("Build"), 88);
    expect(style()).not.toBe(before);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(style()).toBe(before);
    fireEvent.pointerUp(window, { clientX: 588, clientY: 300 });
    expect(m.update).not.toHaveBeenCalled();
  });

  it("moves a whole chain along, as far as each task needs", async () => {
    m.relations = [blocks("Design", "Build"), blocks("Build", "Ship")];
    show();

    // Three days: Build ends Sep 8, a day after Ship starts.
    dragBy(bar("Design"), 132);
    fireEvent.click(
      screen.getByRole("button", {
        name: "tasks:gantt.dependencies.moveRelated:2",
      }),
    );

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(3));
    expect(m.update).toHaveBeenCalledWith("Build", day(9, 6), day(9, 8));
    expect(m.update).toHaveBeenCalledWith("Ship", day(9, 8), day(9, 9));
  });

  it("moves a due-only related task by its due date", async () => {
    setTasks(
      task("Design", "2026-09-01", "2026-09-03"),
      task("Build", null, "2026-09-03"),
    );
    show();

    dragBy(bar("Design"), 88);
    fireEvent.click(
      screen.getByRole("button", {
        name: "tasks:gantt.dependencies.moveRelated:1",
      }),
    );

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(2));
    expect(m.update).toHaveBeenLastCalledWith("Build", day(9, 5), day(9, 5));
  });

  it("leaves the related tasks alone when the moved one fails to save", async () => {
    m.update.mockImplementation((id: string) =>
      id === "Design"
        ? Promise.reject(new Error("Server said no"))
        : Promise.resolve({}),
    );
    show();

    dragBy(bar("Design"), 88);
    fireEvent.click(
      screen.getByRole("button", {
        name: "tasks:gantt.dependencies.moveRelated:1",
      }),
    );

    await waitFor(() => expect(m.toastError).toHaveBeenCalledTimes(1));
    expect(m.toastError).toHaveBeenCalledWith("Server said no");
    expect(m.update).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledWith("Design", day(9, 3), day(9, 5));
  });

  it("keeps asking when someone else's change makes the conflict look old", () => {
    const view = show();
    dragBy(bar("Design"), 88);

    // Build now starts before Design's saved end, so against the latest
    // dates the dependency was already broken; the user still hasn't
    // answered for theirs.
    setTasks(
      task("Design", "2026-09-01", "2026-09-03"),
      task("Build", "2026-09-02", "2026-09-04"),
      task("Ship", "2026-09-07", "2026-09-08"),
    );
    view.rerender(<m.component />);

    expect(m.update).not.toHaveBeenCalled();
    expect(
      within(screen.getByRole("alertdialog")).getByText(
        "tasks:gantt.dependencies.title:1",
      ),
    ).toBeInTheDocument();
  });

  it("keeps a reassignment made while it asks", () => {
    const view = show();
    dragBy(bar("Design"), 88);

    setTasks(
      {
        ...task("Design", "2026-09-01", "2026-09-03"),
        userId: "bob",
        assigneeId: "bob",
        assigneeName: "Bob",
      },
      task("Build", "2026-09-03", "2026-09-05"),
      task("Ship", "2026-09-07", "2026-09-08"),
    );
    view.rerender(<m.component />);
    fireEvent.click(
      screen.getByRole("button", { name: "tasks:gantt.dependencies.moveOnly" }),
    );

    expect(m.update).toHaveBeenCalledWith("Design", day(9, 3), day(9, 5));
    // Moving it never puts the old assignee back.
    expect(m.assign).not.toHaveBeenCalled();
  });

  it("never lets a related task's queue skip ahead of its earlier save", async () => {
    let finishFirstBuildSave: (() => void) | undefined;
    m.update.mockImplementation((id: string) => {
      if (id === "Design") return Promise.reject(new Error("Server said no"));
      if (!finishFirstBuildSave)
        return new Promise((resolve) => {
          finishFirstBuildSave = () => resolve({});
        });
      return Promise.resolve({});
    });
    show();

    dragBy(bar("Build"), 88);
    // Design over the moved Build; its save fails while Build's is open.
    dragBy(bar("Design"), 132);
    fireEvent.click(
      screen.getByRole("button", {
        name: "tasks:gantt.dependencies.moveRelated:1",
      }),
    );
    await waitFor(() => expect(m.toastError).toHaveBeenCalledTimes(1));
    dragBy(bar("Build"), 44);
    await Promise.resolve();

    const buildSaves = () =>
      m.update.mock.calls.filter(([id]) => id === "Build").length;
    expect(buildSaves()).toBe(1);
    // The moves made on top of the failed save are dropped with it, but only
    // once Build's first save has settled.
    finishFirstBuildSave?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(buildSaves()).toBe(1);
  });

  it("plans from the latest data when tasks change while it asks", async () => {
    const view = show();
    dragBy(bar("Design"), 88);

    // Someone else lengthens Build to start a day later meanwhile.
    setTasks(
      task("Design", "2026-09-01", "2026-09-03"),
      task("Build", "2026-09-04", "2026-09-07"),
      task("Ship", "2026-09-07", "2026-09-08"),
    );
    view.rerender(<m.component />);
    fireEvent.click(
      screen.getByRole("button", {
        name: "tasks:gantt.dependencies.moveRelated:1",
      }),
    );

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(2));
    expect(m.update).toHaveBeenLastCalledWith("Build", day(9, 5), day(9, 8));
  });

  it("saves the change once the latest data no longer breaks anything", async () => {
    const view = show();
    dragBy(bar("Design"), 88);

    setTasks(
      task("Design", "2026-09-01", "2026-09-03"),
      task("Build", "2026-09-06", "2026-09-08"),
      task("Ship", "2026-09-07", "2026-09-08"),
    );
    view.rerender(<m.component />);

    await waitFor(() => expect(m.update).toHaveBeenCalledTimes(1));
    expect(m.update).toHaveBeenCalledWith("Design", day(9, 3), day(9, 5));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
