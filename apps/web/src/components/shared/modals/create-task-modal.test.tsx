import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";

import CreateTaskModal from "./create-task-modal";
import { TaskReleaseOriginProvider } from "@/components/task/task-release-origin-context";

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

function createWrapper(queryClient = createTestQueryClient()) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
  };
}

const useLocation = vi.fn();
const deleteTask = vi.fn(async () => {});
const updateTask = vi.fn(async (input: Record<string, unknown>) => input);
const setProject = vi.fn();
let workspaceId = "workspace-1";
let projectMembers:
  | { id: string; name: string; email: string; image: null }[]
  | undefined;
const awayLabels = vi.fn(
  (_workspaceId: string, _options: { enabled: boolean }) =>
    new Map<string, string>(),
);
let projects: { id: string; name: string; slug: string }[] | undefined;
let columnsError = false;
let columnsFetching = false;
let canManageFeature = true;
let canUpdateItems = true;
let releasesFetching = false;
let releasesError = false;
const refetchReleases = vi.fn();
const refetchColumns = vi.fn();
let projectColumns:
  | { id: string; slug: string; name: string; isFinal: boolean }[]
  | undefined;
let storedProject: { id: string; columns: unknown[] } | null = null;
let uploadAsset: ((file: File) => Promise<unknown>) | undefined;
const stageUpload = vi.fn();
let customFieldDefs: unknown[] | undefined;
let projectFeatures:
  | {
      id: string;
      title: string;
      number: number | null;
      status: string;
      releaseId?: string | null;
    }[]
  | undefined;
let releases:
  | {
      id: string;
      name: string;
      startDate: string;
      codeFreezeDate: string;
      submissionDate: string;
      projectId?: string;
    }[]
  | undefined;
vi.mock("@/hooks/queries/milestone/use-get-milestones", () => ({
  useGetMilestones: () => ({
    data: [{ id: "m1", title: "Launch milestone", releaseId: "r24" }],
    isPending: false,
    isError: false,
  }),
}));
let goesToTriage = false;
vi.mock("@/hooks/use-routes-to-triage", () => ({
  useRoutesToTriage: () => goesToTriage,
}));
vi.mock("@/lib/upload-draft-asset", () => ({
  uploadDraftAsset: (...args: unknown[]) => stageUpload(...args),
}));

beforeEach(() => {
  goesToTriage = false;
  canManageFeature = true;
  canUpdateItems = true;
  releasesFetching = false;
  releasesError = false;
  refetchReleases.mockReset();
  workspaceId = "workspace-1";
  projectMembers = undefined;
  awayLabels.mockReturnValue(new Map());
  projects = [
    { id: "project-1", name: "Alpha", slug: "alp" },
    { id: "project-2", name: "Beta", slug: "bet" },
  ];
  storedProject = null;
  setProject.mockReset();
  customFieldDefs = undefined;
  projectFeatures = [
    { id: "checkout", title: "Checkout", number: 3, status: "to-do" },
  ];
  releases = [
    {
      id: "r24",
      projectId: "project-1",
      name: "2.4",
      startDate: "2026-10-01",
      codeFreezeDate: "2026-10-15",
      submissionDate: "2026-10-20",
    },
    {
      id: "r25",
      projectId: "project-1",
      name: "2.5",
      startDate: "2026-11-01",
      codeFreezeDate: "2026-11-15",
      submissionDate: "2026-11-20",
    },
  ];
  columnsError = false;
  columnsFetching = false;
  refetchColumns.mockImplementation(async () => ({
    data: projectColumns,
    isError: columnsError,
  }));
  projectColumns = [
    { id: "todo", slug: "to-do", name: "To Do", isFinal: false },
  ];
  useLocation.mockReturnValue({ pathname: "/dashboard/workspace/workspace-1" });
});
const createTask = vi.fn(async (input: Record<string, unknown>) => ({
  id: input.type === "feature" ? "feature-1" : "task-1",
  title: input.title,
  status: input.type === "feature" ? null : input.status,
  type: input.type,
  projectId: input.projectId,
  createdAt: "2026-08-05T00:00:00.000Z",
}));

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

vi.mock("@tanstack/react-router", () => ({
  useLocation: () => useLocation(),
  useParams: ({
    select,
  }: {
    select: (params: { workspaceId?: string }) => unknown;
  }) =>
    select({
      workspaceId: useLocation().pathname.match(/\/workspace\/([^/]+)/)?.[1],
    }),
}));

vi.mock("@/components/task/task-description-editor", () => ({
  default: (props: {
    taskId?: string;
    uploadAsset: (file: File) => Promise<unknown>;
    onChange: (value: string) => void;
    disabled?: boolean;
  }) => {
    uploadAsset = props.uploadAsset;
    return (
      <textarea
        data-testid="description-editor"
        data-task-id={props.taskId}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.target.value)}
      />
    );
  },
}));

vi.mock("@/hooks/mutations/label/use-create-label", () => ({
  default: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("@/hooks/mutations/task/use-create-task", () => ({
  default: () => ({ mutateAsync: createTask }),
}));

vi.mock("@/hooks/mutations/task/use-delete-task", () => ({
  useDeleteTask: () => ({ mutateAsync: deleteTask }),
}));

vi.mock("@/hooks/mutations/task/use-update-task", () => ({
  useUpdateTask: () => ({ mutateAsync: updateTask }),
}));

vi.mock("@/hooks/queries/label/use-get-labels-by-workspace", () => ({
  default: () => ({ data: [] }),
}));

vi.mock("@/hooks/queries/workspace/use-active-workspace", () => ({
  default: () => ({ data: { id: workspaceId, name: "WS" } }),
}));

vi.mock(
  "@/hooks/queries/workspace-users/use-get-active-workspace-users",
  () => ({
    useGetActiveWorkspaceUsers: () => ({ data: { members: [] } }),
  }),
);

vi.mock("@/hooks/queries/workspace-users/use-get-project-members", () => ({
  default: () => ({ data: projectMembers }),
}));

vi.mock("@/components/time-off/away/use-away-labels", () => ({
  useAwayLabels: (id: string, options: { enabled: boolean }) =>
    awayLabels(id, options),
}));

vi.mock("@/hooks/use-workspace-permission", () => ({
  useWorkspacePermission: () => ({
    canWorkItem: (_type: string, action: string) =>
      action !== "update" || canUpdateItems,
    canCreateLabels: () => true,
    canCreateMilestones: () => canManageFeature,
    canUpdateTasks: () => canManageFeature,
    canUpdateBugs: () => canManageFeature,
    isCheckingPermissions: false,
  }),
}));

vi.mock("@/hooks/queries/column/use-get-columns", () => ({
  useGetColumns: () => ({
    data: projectColumns,
    isError: columnsError,
    isFetching: columnsFetching,
    refetch: refetchColumns,
  }),
}));

vi.mock(
  "@/hooks/queries/custom-field/use-get-custom-fields-by-project",
  () => ({
    default: () => ({ data: customFieldDefs }),
  }),
);

vi.mock("@/hooks/queries/task/use-get-project-features", () => ({
  useGetProjectFeatures: () => ({
    data: projectFeatures,
    isPending: projectFeatures === undefined,
  }),
}));

vi.mock("@/hooks/queries/release/use-get-releases", () => ({
  useGetReleases: () => ({
    data: releases,
    isPending: releases === undefined,
    isError: releasesError,
    isFetching: releasesFetching,
    refetch: refetchReleases,
  }),
}));

vi.mock("./create-task/feature-composition", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("./create-task/feature-composition")>();
  return {
    ...actual,
    FeatureComposer: ({
      value,
      onChange,
      disabled,
      canManage,
      defaultReleaseId,
    }: {
      value: import("./create-task/feature-composition").FeatureCompositionDraft;
      onChange: (
        value: import("./create-task/feature-composition").FeatureCompositionDraft,
      ) => void;
      disabled?: boolean;
      canManage: boolean;
      defaultReleaseId?: string | null;
    }) => (
      <section aria-label="Feature composer">
        <output data-testid="feature-composition-state">
          {JSON.stringify(value)}
        </output>
        {canManage && (
          <>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onChange({
                  ...value,
                  milestones: [
                    ...value.milestones,
                    {
                      key: "m1",
                      title: "Launch",
                      leadId: null,
                      priority: "no-priority",
                      releaseId: defaultReleaseId ?? null,
                    },
                  ],
                })
              }
            >
              Add milestone draft
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onChange({
                  ...value,
                  existingTasks: [
                    {
                      id: "existing",
                      title: "Existing",
                      number: 4,
                      type: "bug",
                      projectSlug: "ALP",
                      releaseId: null,
                      releaseName: null,
                      milestoneKey: null,
                    },
                  ],
                })
              }
            >
              Link existing work
            </button>
            {value.milestones.length > 0 && value.existingTasks.length > 0 && (
              <button
                type="button"
                disabled={disabled}
                onClick={() =>
                  onChange({
                    ...value,
                    existingTasks: value.existingTasks.map((task) => ({
                      ...task,
                      milestoneKey: value.milestones[0].key,
                    })),
                  })
                }
              >
                Place existing work in milestone
              </button>
            )}
          </>
        )}
        {canManage && value.milestones.length > 0 && (
          <>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onChange({
                  ...value,
                  newTasks: [
                    ...value.newTasks,
                    {
                      key: `new${value.newTasks.length + 1}`,
                      title: "Draft Task",
                      type: "task",
                      milestoneKey: value.milestones[0].key,
                    },
                  ],
                })
              }
            >
              Add new draft
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onChange({
                  ...value,
                  newTasks: [
                    ...value.newTasks,
                    {
                      key: `new${value.newTasks.length + 1}`,
                      title: "Draft Bug",
                      type: "bug",
                      milestoneKey: value.milestones[0].key,
                    },
                  ],
                })
              }
            >
              Add new bug draft
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onChange({
                  ...value,
                  newTasks: value.newTasks.map((task) => ({
                    ...task,
                    title: " ",
                  })),
                })
              }
            >
              Blank draft title
            </button>
            <select
              aria-label="Milestone release"
              value={value.milestones[0].releaseId ?? ""}
              disabled={disabled}
              onChange={(event) =>
                onChange({
                  ...value,
                  milestones: value.milestones.map((milestone, index) =>
                    index === 0
                      ? { ...milestone, releaseId: event.target.value || null }
                      : milestone,
                  ),
                })
              }
            >
              <option value="">No release</option>
              <option value="r24">2.4</option>
              <option value="r25">2.5</option>
            </select>
          </>
        )}
      </section>
    ),
  };
});

vi.mock("@/hooks/queries/project/use-get-projects", () => ({
  default: () => ({ data: projects }),
}));

vi.mock("@/store/project", () => {
  const state = () => ({ project: storedProject, setProject });
  return { default: Object.assign(state, { getState: state }) };
});

vi.mock("@/lib/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: "3rdParty", init: vi.fn() },
}));

describe("CreateTaskModal", () => {
  it("creates a task without offering labels when the role can't update tasks", async () => {
    canUpdateItems = false;
    useLocation.mockReturnValue({
      pathname: "/dashboard/workspace/workspace-1/project/project-1/board",
    });
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    expect(
      screen.getByRole("button", { name: "common:modals.createTask.labels" }),
    ).toBeDisabled();
    enterTitle();
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
  });

  it("keeps unsaved input while discard confirmation is open", async () => {
    useLocation.mockReturnValue({
      pathname: "/dashboard/workspace/workspace-1/project/project-1/board",
    });
    const onClose = vi.fn();

    render(<CreateTaskModal open onClose={onClose} />, {
      wrapper: createWrapper(),
    });

    const titleInput = screen.getByPlaceholderText(
      "common:modals.createTask.taskTitlePlaceholder",
    );
    fireEvent.change(titleInput, { target: { value: "Unsaved task" } });

    const backdrop = document.querySelector('[data-slot="dialog-backdrop"]');
    expect(backdrop).not.toBeNull();
    fireEvent.pointerDown(backdrop as Element);
    fireEvent.pointerUp(backdrop as Element);
    fireEvent.click(backdrop as Element);

    expect(onClose).not.toHaveBeenCalled();
    expect(
      await screen.findByText("common:modals.createTask.discardTitle"),
    ).toBeTruthy();
    expect(titleInput).toHaveValue("Unsaved task");

    fireEvent.keyDown(document, { key: "Enter", ctrlKey: true });

    expect(createTask).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes after the user confirms discarding unsaved input", async () => {
    useLocation.mockReturnValue({
      pathname: "/dashboard/workspace/workspace-1/project/project-1/board",
    });
    const onClose = vi.fn();

    render(<CreateTaskModal open onClose={onClose} />, {
      wrapper: createWrapper(),
    });

    fireEvent.change(
      screen.getByPlaceholderText(
        "common:modals.createTask.taskTitlePlaceholder",
      ),
      {
        target: { value: "Unsaved task" },
      },
    );
    const backdrop = document.querySelector('[data-slot="dialog-backdrop"]');
    fireEvent.pointerDown(backdrop as Element);
    fireEvent.pointerUp(backdrop as Element);
    fireEvent.click(backdrop as Element);

    await screen.findByText("common:modals.createTask.discardTitle");

    fireEvent.click(screen.getByText("common:modals.createTask.discardButton"));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("treats a selected project as unsaved input", async () => {
    useLocation.mockReturnValue({
      pathname: "/dashboard/workspace/workspace-1",
    });

    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });

    fireEvent.click(screen.getByText("common:modals.createTask.selectProject"));
    fireEvent.click(await screen.findByText("Beta"));
    const backdrop = document.querySelector('[data-slot="dialog-backdrop"]');
    fireEvent.pointerDown(backdrop as Element);
    fireEvent.pointerUp(backdrop as Element);
    fireEvent.click(backdrop as Element);

    expect(
      await screen.findByText("common:modals.createTask.discardTitle"),
    ).toBeTruthy();
  });

  it("shows a project picker and creates the task in the chosen project", async () => {
    useLocation.mockReturnValue({
      pathname: "/dashboard/workspace/workspace-1",
    });

    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });

    const pickerTrigger = screen.getByText(
      "common:modals.createTask.selectProject",
    );
    fireEvent.click(pickerTrigger);
    fireEvent.click(await screen.findByText("Beta"));

    fireEvent.change(
      screen.getByPlaceholderText(
        "common:modals.createTask.taskTitlePlaceholder",
      ),
      {
        target: { value: "Picked project task" },
      },
    );
    fireEvent.submit(document.querySelector("form") as HTMLFormElement);

    await vi.waitFor(() => {
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Picked project task",
          projectId: "project-2",
        }),
      );
    });
  });

  it("creates Home tasks in the first open custom column and shows its name", async () => {
    projectColumns = [
      { id: "done", slug: "done", name: "Finished", isFinal: true },
      {
        id: "ready",
        slug: "ready-for-work",
        name: "Ready for work",
        isFinal: false,
      },
    ];
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    expect(screen.getByText("Ready for work")).toBeInTheDocument();
    enterTitle();
    submit();
    await vi.waitFor(() =>
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({ status: "ready-for-work" }),
      ),
    );
  });

  it("waits for the chosen project's columns before submitting", async () => {
    projectColumns = undefined;
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    expect(
      screen.getByText("common:modals.createTask.createButton"),
    ).toBeDisabled();
    submit();
    expect(createTask).not.toHaveBeenCalled();
  });

  it("uses fresh workflow columns when a cached open column became final", async () => {
    refetchColumns.mockResolvedValue({
      data: [
        { id: "todo", slug: "to-do", name: "Completed", isFinal: true },
        { id: "ready", slug: "ready", name: "Ready", isFinal: false },
      ],
      isError: false,
    });
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    submit();
    await vi.waitFor(() =>
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({ status: "ready" }),
      ),
    );
  });

  it("does not create from cached columns when the submission refresh fails", async () => {
    refetchColumns.mockResolvedValue({ data: projectColumns, isError: true });
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    submit();
    await vi.waitFor(() => expect(refetchColumns).toHaveBeenCalledOnce());
    expect(createTask).not.toHaveBeenCalled();
  });

  it("waits for refreshing cached workflow columns", async () => {
    columnsFetching = true;
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    expect(
      screen.getByText("common:modals.createTask.createButton"),
    ).toBeDisabled();
    submit();
    expect(createTask).not.toHaveBeenCalled();
  });

  it("does not publish after closing during workflow verification", async () => {
    let finish!: (value: unknown) => void;
    refetchColumns.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    submit();
    view.rerender(<CreateTaskModal open={false} onClose={vi.fn()} />);
    await act(async () => {
      finish({ data: projectColumns, isError: false });
    });
    expect(createTask).not.toHaveBeenCalled();
  });

  it("offers a retry when project statuses could not be loaded", async () => {
    projectColumns = undefined;
    columnsError = true;
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "common:modals.createTask.statusLoadError",
    );
    fireEvent.click(screen.getByText("common:error.tryAgain"));
    expect(refetchColumns).toHaveBeenCalledOnce();
    submit();
    expect(createTask).not.toHaveBeenCalled();
  });

  it("uses planned instead of an ambiguous open/final status slug", async () => {
    projectColumns = [
      { id: "done", slug: "shared", name: "Finished", isFinal: true },
      { id: "open", slug: "shared", name: "Open", isFinal: false },
    ];
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    submit();
    await vi.waitFor(() =>
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({ status: "planned" }),
      ),
    );
  });

  it("uses planned when every column is final", async () => {
    projectColumns = [
      { id: "done", slug: "done", name: "Finished", isFinal: true },
    ];
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    submit();
    await vi.waitFor(() =>
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({ status: "planned" }),
      ),
    );
  });

  it("keeps an explicit planned status even when the project has custom columns", async () => {
    projectColumns = [
      { id: "ready", slug: "ready", name: "Ready", isFinal: false },
    ];
    render(<CreateTaskModal open status="planned" onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    submit();
    await vi.waitFor(() =>
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({ status: "planned" }),
      ),
    );
  });

  it("hides the picker when a project is in scope from the route", () => {
    useLocation.mockReturnValue({
      pathname: "/dashboard/workspace/workspace-1/project/project-1/board",
    });

    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });

    expect(
      screen.queryByText("common:modals.createTask.selectProject"),
    ).toBeNull();
  });

  it("says when new work will wait in Triage", () => {
    useLocation.mockReturnValue({
      pathname: "/dashboard/workspace/workspace-1/project/project-1/board",
    });
    goesToTriage = true;
    render(<CreateTaskModal open onClose={vi.fn()} type="bug" />, {
      wrapper: createWrapper(),
    });
    expect(screen.getByText("tasks:triage.createNote")).toBeTruthy();
    cleanup();

    goesToTriage = false;
    render(<CreateTaskModal open onClose={vi.fn()} type="bug" />, {
      wrapper: createWrapper(),
    });
    expect(screen.queryByText("tasks:triage.createNote")).toBeNull();
  });
});

function enterTitle(title = "Private task") {
  fireEvent.change(
    screen.getByPlaceholderText(
      "common:modals.createTask.taskTitlePlaceholder",
    ),
    {
      target: { value: title },
    },
  );
}

async function chooseBeta() {
  fireEvent.click(screen.getByText("common:modals.createTask.selectProject"));
  fireEvent.click(await screen.findByText("Beta"));
}

function submit() {
  fireEvent.submit(document.querySelector("form") as HTMLFormElement);
}

describe("CreateTaskModal assignee", () => {
  it("shows until when a member is away, loading it only once the list opens", async () => {
    useLocation.mockReturnValue({
      pathname: "/dashboard/workspace/workspace-1/project/project-1/board",
    });
    projectMembers = [
      { id: "user-2", name: "Ana Lee", email: "ana@example.com", image: null },
      { id: "user-3", name: "Ben Ito", email: "ben@example.com", image: null },
    ];
    awayLabels.mockReturnValue(new Map([["user-2", "Away until Nov 20"]]));

    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    expect(awayLabels).toHaveBeenLastCalledWith("workspace-1", {
      enabled: false,
    });

    fireEvent.click(
      screen.getByRole("button", { name: "common:modals.createTask.assign" }),
    );

    expect(awayLabels).toHaveBeenLastCalledWith("workspace-1", {
      enabled: true,
    });
    const hint = await screen.findByText("Away until Nov 20");
    expect(hint.closest("button")).toHaveTextContent("Ana Lee");
    expect(
      screen.getByRole("button", { name: /Ben Ito/ }),
    ).not.toHaveTextContent("Away until");
  });
});

describe("CreateTaskModal context isolation", () => {
  it("never falls back to the last globally visited project", () => {
    storedProject = { id: "foreign-project", columns: [] };
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    enterTitle();
    expect(
      screen.getByText("common:modals.createTask.createButton"),
    ).toBeDisabled();
    submit();
    expect(createTask).not.toHaveBeenCalled();
  });

  it("clears selected project and private fields after close and reopen", async () => {
    const props = { open: true, onClose: vi.fn() };
    const view = render(<CreateTaskModal {...props} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    view.rerender(<CreateTaskModal {...props} open={false} />);
    view.rerender(<CreateTaskModal {...props} />);
    expect(
      screen.getByPlaceholderText(
        "common:modals.createTask.taskTitlePlaceholder",
      ),
    ).toHaveValue("");
    enterTitle("New task");
    submit();
    expect(createTask).not.toHaveBeenCalled();
  });

  it("clears workspace A's selection when workspace B becomes active", async () => {
    const view = render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    workspaceId = "workspace-2";
    projects = [{ id: "project-3", name: "Gamma", slug: "gam" }];
    useLocation.mockReturnValue({
      pathname: "/dashboard/workspace/workspace-2",
    });
    view.rerender(<CreateTaskModal open onClose={vi.fn()} />);
    enterTitle("Workspace B secret");
    submit();
    expect(createTask).not.toHaveBeenCalled();
    expect(
      screen.getByText("common:modals.createTask.selectProject"),
    ).toBeInTheDocument();
  });

  it("does not expose the previous workspace while the route's workspace is loading", async () => {
    const view = render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    useLocation.mockReturnValue({
      pathname: "/dashboard/workspace/workspace-2",
    });
    view.rerender(<CreateTaskModal open onClose={vi.fn()} />);
    expect(screen.queryByTestId("description-editor")).toBeNull();
    expect(createTask).not.toHaveBeenCalled();
  });

  it.each([undefined, []])(
    "rejects explicit project IDs until current workspace query proves membership (%s)",
    async (data) => {
      projects = data;
      render(<CreateTaskModal open projectId="project-2" onClose={vi.fn()} />, {
        wrapper: createWrapper(),
      });
      enterTitle();
      submit();
      await expect(uploadAsset?.(new File(["x"], "x.png"))).rejects.toThrow();
      expect(createTask).not.toHaveBeenCalled();
    },
  );

  it("stages attachments without creating a task and claims them only on submit", async () => {
    stageUpload.mockResolvedValue({
      id: "staged-1",
      url: "/asset/staged-1",
      kind: "image",
    });
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    await act(async () => {
      await uploadAsset?.(new File(["x"], "x.png"));
    });
    expect(createTask).not.toHaveBeenCalled();
    expect(updateTask).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("description-editor"), {
      target: { value: "![image](/asset/staged-1)" },
    });
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        draftAssetIds: ["staged-1"],
        projectId: "project-2",
      }),
    );
  });

  it("does not submit while attachments are uploading", async () => {
    let finish!: (value: unknown) => void;
    stageUpload.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    enterTitle();
    let pending!: Promise<unknown>;
    act(() => {
      pending = uploadAsset!(new File(["x"], "x.png"));
    });
    expect(
      screen.getByText("activity:comment.editor.uploadingFile"),
    ).toBeDisabled();
    submit();
    expect(createTask).not.toHaveBeenCalled();
    await act(async () => {
      finish({ id: "staged-2" });
      await pending;
    });
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
  });

  it("closing after an upload creates no published task or deletion side effect", async () => {
    stageUpload.mockResolvedValue({ id: "staged-1" });
    const view = render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await act(async () => {
      await uploadAsset?.(new File(["x"], "x.png"));
    });
    view.rerender(<CreateTaskModal open={false} onClose={vi.fn()} />);
    expect(createTask).not.toHaveBeenCalled();
    expect(deleteTask).not.toHaveBeenCalled();
    expect(setProject).not.toHaveBeenCalled();
  });
});

const customField = (
  id: string,
  type: string,
  required: boolean,
  defaultValue: string | null = null,
) => ({
  id,
  projectId: "project-2",
  name: id,
  type,
  required,
  defaultValue,
  options: null,
  position: 0,
  createdAt: "",
  updatedAt: "",
});

describe("CreateTaskModal custom fields", () => {
  it("flags empty required fields instead of creating, then sends the filled values", async () => {
    customFieldDefs = [
      customField("customer", "text", true),
      customField("billable", "boolean", true, "false"),
      customField("points", "number", false),
    ];
    render(<CreateTaskModal open onClose={vi.fn()} projectId="project-2" />, {
      wrapper: createWrapper(),
    });
    enterTitle();
    submit();

    expect(
      await screen.findByText("tasks:customFields.missingRequired"),
    ).toBeInTheDocument();
    expect(createTask).not.toHaveBeenCalled();
    const customerChip = document.querySelector(
      '[data-custom-field="customer"]',
    ) as HTMLElement;
    expect(document.activeElement).toBe(customerChip);

    fireEvent.click(customerChip);
    const input = await screen.findByLabelText("customer");
    fireEvent.change(input, { target: { value: "Acme Corp" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await vi.waitFor(() =>
      expect(
        screen.queryByText("tasks:customFields.missingRequired"),
      ).not.toBeInTheDocument(),
    );
    submit();
    await vi.waitFor(() =>
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          customFields: [
            { fieldId: "customer", value: "Acme Corp" },
            { fieldId: "billable", value: "false" },
          ],
        }),
      ),
    );
  });
});

const featureChip = (name = "common:modals.createTask.feature") =>
  screen.getByRole("button", { name });

async function openFeaturePicker(name?: string) {
  fireEvent.click(featureChip(name));
  return screen.findByPlaceholderText(
    "common:modals.createTask.searchFeatures",
  );
}

async function pickFeature(option: RegExp) {
  await openFeaturePicker();
  await act(async () => {
    fireEvent.click(await screen.findByRole("option", { name: option }));
  });
}

async function chooseNewFeature(title: string) {
  const search = await openFeaturePicker();
  fireEvent.change(search, { target: { value: title } });
  await act(async () => {
    fireEvent.click(
      await screen.findByRole("option", {
        name: /common:modals.createTask.createFeature/,
      }),
    );
  });
}

const sentRequests = () =>
  createTask.mock.calls.map(([input]) => ({
    title: input.title,
    type: input.type,
    featureId: input.featureId,
  }));

describe("CreateTaskModal features", () => {
  it("assigns a Bug to a milestone in the selected feature", async () => {
    render(
      <CreateTaskModal
        open
        type="bug"
        projectId="project-1"
        status="planned"
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );
    fireEvent.change(
      screen.getByPlaceholderText(
        "common:modals.createTask.bugTitlePlaceholder",
      ),
      { target: { value: "Bug in milestone" } },
    );
    await pickFeature(/Checkout/);
    fireEvent.click(
      screen.getByRole("button", {
        name: "tasks:milestones.property: tasks:milestones.none",
      }),
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /^Launch milestone/ }),
    );
    submit();
    await vi.waitFor(() =>
      expect(createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "bug",
          featureId: "checkout",
          milestoneId: "m1",
        }),
      ),
    );
  });
  it("clears the draft milestone when changing feature", async () => {
    render(
      <CreateTaskModal
        open
        projectId="project-1"
        status="planned"
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );
    fireEvent.change(
      screen.getByPlaceholderText(
        "common:modals.createTask.taskTitlePlaceholder",
      ),
      { target: { value: "Card form" } },
    );
    await pickFeature(/Checkout/);
    fireEvent.click(
      screen.getByRole("button", {
        name: "tasks:milestones.property: tasks:milestones.none",
      }),
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /^Launch milestone/ }),
    );
    await openFeaturePicker("common:modals.createTask.feature Checkout");
    fireEvent.click(
      await screen.findByRole("option", {
        name: "common:modals.createTask.noFeature",
      }),
    );
    expect(
      screen.queryByRole("button", { name: /tasks:milestones.property/ }),
    ).not.toBeInTheDocument();
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(createTask.mock.calls[0][0]).not.toHaveProperty("milestoneId");
  });
  it("creates a feature, in the feature's words, without a feature of its own", async () => {
    const { toast } = await import("@/lib/toast");
    render(<CreateTaskModal open type="feature" onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();

    expect(
      screen.getByText("common:modals.createTask.titleFeature"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("common:modals.createTask.createButtonFeature"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: "common:modals.createTask.feature",
      }),
    ).toBeNull();
    fireEvent.change(
      screen.getByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
      { target: { value: "Checkout v2" } },
    );
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(createTask).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "project-2", type: "feature" }),
    );
    expect(sentRequests()).toEqual([
      { title: "Checkout v2", type: "feature", featureId: undefined },
    ]);
    expect(toast.success).toHaveBeenCalledWith(
      "common:modals.createTask.successCreatedFeature",
      expect.anything(),
    );
  });

  it("switches a task to a feature with the Type chip", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await pickFeature(/Checkout/);

    fireEvent.click(
      screen.getByRole("button", {
        name: "common:modals.createTask.type common:modals.createTask.typeTask",
      }),
    );
    fireEvent.click(
      await screen.findByRole("menuitemradio", {
        name: /common:modals.createTask.typeFeature/,
      }),
    );

    expect(
      await screen.findByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: "common:modals.createTask.feature Checkout",
      }),
    ).toBeNull();
    fireEvent.change(
      screen.getByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
      { target: { value: "Payments" } },
    );
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(sentRequests()).toEqual([
      { title: "Payments", type: "feature", featureId: undefined },
    ]);
  });

  it("creates a Bug in a Feature and selected milestone with release inheritance", async () => {
    projectFeatures = [
      {
        id: "checkout",
        title: "Checkout",
        number: 3,
        status: "to-do",
        releaseId: "r24",
      },
    ];
    render(
      <CreateTaskModal
        open
        type="bug"
        projectId="project-2"
        status="planned"
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );
    fireEvent.change(
      screen.getByPlaceholderText(
        "common:modals.createTask.bugTitlePlaceholder",
      ),
      { target: { value: "Fix checkout crash" } },
    );
    await pickFeature(/Checkout/);
    await pickMilestone();
    expect(
      screen.getByRole("button", {
        name: /common:modals.createTask.releaseFromMilestone/,
      }),
    ).toBeInTheDocument();
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(createTask.mock.calls[0][0]).toMatchObject({
      title: "Fix checkout crash",
      type: "bug",
      featureId: "checkout",
      status: "planned",
    });
    expect(createTask.mock.calls[0][0]).not.toHaveProperty("releaseId");
  });

  it("explains that a project comes first", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });

    fireEvent.click(featureChip());

    expect(
      await screen.findByText(
        "common:modals.createTask.chooseProjectForFeature",
      ),
    ).toBeInTheDocument();
  });

  it("creates the task in the picked feature", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await pickFeature(/Checkout/);

    expect(
      featureChip("common:modals.createTask.feature Checkout"),
    ).toBeInTheDocument();
    enterTitle("Card form");
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(sentRequests()).toEqual([
      { title: "Card form", type: "task", featureId: "checkout" },
    ]);
  });

  it("creates a new feature first, then the task in it", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await chooseNewFeature("Payments");

    expect(
      featureChip(
        "common:modals.createTask.feature common:modals.createTask.newFeatureSuffix",
      ),
    ).toBeInTheDocument();
    expect(createTask).not.toHaveBeenCalled();
    enterTitle("Card form");
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));
    expect(sentRequests()).toEqual([
      { title: "Payments", type: "feature", featureId: undefined },
      { title: "Card form", type: "task", featureId: "feature-1" },
    ]);
    expect(createTask.mock.calls[0][0]).toMatchObject({
      projectId: "project-2",
      description: "",
    });
  });

  it("creates nothing for a new feature when the dialog is discarded", async () => {
    const onClose = vi.fn();
    render(<CreateTaskModal open onClose={onClose} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await chooseNewFeature("Payments");
    enterTitle("Card form");

    fireEvent.click(screen.getByText("common:actions.cancel"));
    fireEvent.click(
      await screen.findByText("common:modals.createTask.discardButton"),
    );

    expect(onClose).toHaveBeenCalledOnce();
    expect(createTask).not.toHaveBeenCalled();
  });

  it("clears the feature when the project changes", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await pickFeature(/Checkout/);

    fireEvent.click(screen.getByText("Beta"));
    fireEvent.click(await screen.findByText("Alpha"));

    expect(featureChip()).toBeInTheDocument();
    enterTitle("Card form");
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(sentRequests()).toEqual([
      { title: "Card form", type: "task", featureId: undefined },
    ]);
  });

  it("retries a failed task in the feature it already created", async () => {
    const { toast } = await import("@/lib/toast");
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await chooseNewFeature("Payments");
    enterTitle("Card form");
    createTask.mockImplementationOnce(async (input) => ({
      id: "feature-1",
      title: input.title,
      type: input.type,
      status: null,
      projectId: input.projectId,
      createdAt: "2026-08-05T00:00:00.000Z",
    }));
    createTask.mockRejectedValueOnce(new Error("Task failed"));

    submit();

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Task failed"),
    );
    expect(
      featureChip("common:modals.createTask.feature Payments"),
    ).toBeInTheDocument();
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(3));
    expect(sentRequests()).toEqual([
      { title: "Payments", type: "feature", featureId: undefined },
      { title: "Card form", type: "task", featureId: "feature-1" },
      { title: "Card form", type: "task", featureId: "feature-1" },
    ]);
  });

  it("keeps creating features with Create more", async () => {
    render(<CreateTaskModal open type="feature" onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    fireEvent.click(
      screen.getByLabelText("common:modals.createTask.createMore"),
    );
    const title = screen.getByPlaceholderText(
      "common:modals.createTask.featureTitlePlaceholder",
    );
    fireEvent.change(title, { target: { value: "Payments" } });
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(title).toHaveValue(""));
    expect(
      screen.getByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
    ).toBe(title);
  });

  it("keeps the type and the feature for the next one with Create more", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await chooseNewFeature("Payments");
    fireEvent.click(
      screen.getByLabelText("common:modals.createTask.createMore"),
    );
    enterTitle("Card form");
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));

    await vi.waitFor(() =>
      expect(
        screen.getByPlaceholderText(
          "common:modals.createTask.taskTitlePlaceholder",
        ),
      ).toHaveValue(""),
    );
    expect(
      featureChip("common:modals.createTask.feature Payments"),
    ).toBeInTheDocument();
    enterTitle("Card errors");
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(3));
    expect(sentRequests()[2]).toEqual({
      title: "Card errors",
      type: "task",
      featureId: "feature-1",
    });
  });
});

async function chooseType(option: RegExp) {
  fireEvent.click(
    screen.getByRole("button", { name: /^common:modals.createTask.type / }),
  );
  fireEvent.click(await screen.findByRole("menuitemradio", { name: option }));
}

const featureCreated = (input: Record<string, unknown>) => ({
  id: "feature-1",
  title: input.title,
  status: input.type === "feature" ? null : input.status,
  type: input.type,
  projectId: input.projectId,
  createdAt: "2026-08-05T00:00:00.000Z",
});

describe("CreateTaskModal new features", () => {
  it("creates only the feature once the Type chip makes it a feature", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await chooseNewFeature("Payments");

    await chooseType(/common:modals.createTask.typeFeature/);
    fireEvent.change(
      await screen.findByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
      { target: { value: "Checkout v2" } },
    );
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(sentRequests()).toEqual([
      { title: "Checkout v2", type: "feature", featureId: undefined },
    ]);
  });

  it("gives the new feature only its title, not the task's details", async () => {
    render(
      <CreateTaskModal
        open
        projectId="project-2"
        status="in-progress"
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );
    await chooseNewFeature("Payments");
    enterTitle("Card form");
    fireEvent.change(screen.getByTestId("description-editor"), {
      target: { value: "Task notes" },
    });
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));
    expect(createTask.mock.calls[0][0]).toMatchObject({
      title: "Payments",
      type: "feature",
      projectId: "project-2",
      description: "",
    });
    expect(createTask.mock.calls[0][0]).not.toHaveProperty("featureId");
    expect(createTask.mock.calls[1][0]).toMatchObject({
      title: "Card form",
      type: "task",
      featureId: "feature-1",
      status: "in-progress",
      description: "Task notes",
    });
  });

  it("gives the new feature the project's required custom fields", async () => {
    customFieldDefs = [
      customField("customer", "text", true),
      customField("points", "number", false),
    ];
    render(<CreateTaskModal open onClose={vi.fn()} projectId="project-2" />, {
      wrapper: createWrapper(),
    });
    enterTitle("Card form");
    for (const [id, value] of [
      ["customer", "Acme Corp"],
      ["points", "3"],
    ]) {
      fireEvent.click(
        document.querySelector(`[data-custom-field="${id}"]`) as HTMLElement,
      );
      const input = await screen.findByLabelText(id);
      fireEvent.change(input, { target: { value } });
      fireEvent.keyDown(input, { key: "Enter" });
    }
    await chooseNewFeature("Payments");
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));
    // A project requires its required fields of features too; the rest stay
    // the task's own.
    expect(createTask.mock.calls[0][0]).toMatchObject({
      type: "feature",
      customFields: [{ fieldId: "customer", value: "Acme Corp" }],
    });
    expect(createTask.mock.calls[1][0]).toMatchObject({
      type: "task",
      customFields: [
        { fieldId: "customer", value: "Acme Corp" },
        { fieldId: "points", value: "3" },
      ],
    });
  });

  it("lets a new feature's name start with a digit", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} projectId="project-2" />, {
      wrapper: createWrapper(),
    });
    const search = await openFeaturePicker();

    fireEvent.keyDown(search, { key: "2" });
    fireEvent.change(search, { target: { value: "2FA" } });

    expect(
      await screen.findByRole("option", {
        name: /common:modals\.createTask\.createFeature/,
      }),
    ).toBeInTheDocument();
    expect(featureChip()).toBeInTheDocument();
  });

  it("creates the new feature once when submitted twice", async () => {
    let finishFeature!: () => void;
    createTask.mockImplementationOnce(
      (input) =>
        new Promise((resolve) => {
          finishFeature = () => resolve(featureCreated(input));
        }),
    );
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await chooseNewFeature("Payments");
    enterTitle("Card form");

    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    submit();
    fireEvent.keyDown(document, { key: "Enter", metaKey: true });
    await act(async () => finishFeature());

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(sentRequests()).toEqual([
      { title: "Payments", type: "feature", featureId: undefined },
      { title: "Card form", type: "task", featureId: "feature-1" },
    ]);
  });

  it("creates no task when the new feature fails, and tries the feature again", async () => {
    const { toast } = await import("@/lib/toast");
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await chooseNewFeature("Payments");
    enterTitle("Card form");
    createTask.mockRejectedValueOnce(new Error("Feature failed"));

    submit();

    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Feature failed"),
    );
    expect(createTask).toHaveBeenCalledOnce();
    expect(
      featureChip(
        "common:modals.createTask.feature common:modals.createTask.newFeatureSuffix",
      ),
    ).toBeInTheDocument();
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(3));
    expect(sentRequests()).toEqual([
      { title: "Payments", type: "feature", featureId: undefined },
      { title: "Payments", type: "feature", featureId: undefined },
      { title: "Card form", type: "task", featureId: "feature-1" },
    ]);
  });

  it("keeps newly created Features out of the execution board", async () => {
    storedProject = { id: "project-2", columns: [{ id: "to-do", tasks: [] }] };
    setProject.mockImplementation((next) => {
      storedProject = next;
    });
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await chooseNewFeature("Payments");
    enterTitle("Card form");
    submit();

    await vi.waitFor(() => expect(setProject).toHaveBeenCalledTimes(1));
    const board = storedProject as unknown as {
      columns: { tasks: { id: string; featureId?: string }[] }[];
    };
    expect(board.columns[0].tasks.map(({ id }) => id)).toEqual(["task-1"]);
  });

  it("asks to discard a feature in the feature's words", async () => {
    render(<CreateTaskModal open type="feature" onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    fireEvent.change(
      screen.getByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
      { target: { value: "Payments" } },
    );

    fireEvent.click(screen.getByText("common:actions.cancel"));

    expect(
      await screen.findByText("common:modals.createTask.discardTitleFeature"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("common:modals.createTask.discardDescriptionFeature"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("common:modals.createTask.discardButtonFeature"),
    ).toBeInTheDocument();
  });
});

const releaseChip = (label?: string) =>
  screen.getByRole("button", {
    name: label
      ? `common:modals.createTask.release ${label}`
      : "common:modals.createTask.release",
  });

async function pickRelease(option: RegExp, chipLabel?: string) {
  fireEvent.click(releaseChip(chipLabel));
  await screen.findByPlaceholderText("common:modals.createTask.searchReleases");
  await act(async () => {
    fireEvent.click(await screen.findByRole("option", { name: option }));
  });
}

const sentReleases = () =>
  createTask.mock.calls.map(([input]) =>
    "releaseId" in input ? input.releaseId : "follow",
  );

const FROM_FEATURE = "common:modals.createTask.releaseFromMilestone";
async function pickMilestone() {
  fireEvent.click(
    screen.getByRole("button", {
      name: "tasks:milestones.property: tasks:milestones.none",
    }),
  );
  fireEvent.click(
    await screen.findByRole("menuitem", { name: /^Launch milestone/ }),
  );
}

describe("CreateTaskModal releases", () => {
  it("explains that a project comes first", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });

    fireEvent.click(releaseChip());

    expect(
      await screen.findByText(
        "common:modals.createTask.chooseProjectForRelease",
      ),
    ).toBeInTheDocument();
  });

  it("follows the selected milestone release, leaving it to the API", async () => {
    projectFeatures = [
      {
        id: "checkout",
        title: "Checkout",
        number: 3,
        status: "to-do",
        releaseId: "r24",
      },
    ];
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    expect(releaseChip()).toBeInTheDocument();

    await pickFeature(/Checkout/);
    await pickMilestone();
    expect(releaseChip(FROM_FEATURE)).toBeInTheDocument();
    enterTitle("Card form");
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(sentReleases()).toEqual(["follow"]);
  });

  it("ignores old Feature release values in an execution board", async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(["tasks", "project-2"], {
      columns: [
        {
          tasks: [
            {
              id: "checkout",
              title: "Checkout",
              number: 3,
              projectId: "project-2",
              type: "feature",
              status: "to-do",
              releaseId: "r25",
            },
          ],
        },
      ],
    });
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(queryClient),
    });
    await chooseBeta();
    await pickFeature(/Checkout/);
    expect(releaseChip()).toBeInTheDocument();
    expect(screen.queryByText(FROM_FEATURE)).not.toBeInTheDocument();
  });
  it("marks the selected milestone release in the picker", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await pickFeature(/Checkout/);
    await pickMilestone();
    fireEvent.click(releaseChip(FROM_FEATURE));
    expect(
      await screen.findByRole("option", {
        name: /^2\.4tasks:releases.milestoneReleaseHint/,
      }),
    ).toHaveAttribute("aria-current", "true");
  });
  it("overrides the feature's release with a pick", async () => {
    projectFeatures = [
      {
        id: "checkout",
        title: "Checkout",
        number: 3,
        status: "to-do",
        releaseId: "r24",
      },
    ];
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await pickFeature(/Checkout/);
    await pickMilestone();
    await pickRelease(/^2\.5/, FROM_FEATURE);

    expect(releaseChip("2.5")).toBeInTheDocument();
    enterTitle("Card form");
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(sentReleases()).toEqual(["r25"]);
    expect(createTask.mock.calls[0][0]).toMatchObject({
      featureId: "checkout",
    });
  });

  it("sends no release when No release is picked", async () => {
    projectFeatures = [
      {
        id: "checkout",
        title: "Checkout",
        number: 3,
        status: "to-do",
        releaseId: "r24",
      },
    ];
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await pickFeature(/Checkout/);
    await pickMilestone();
    await pickRelease(/common:modals.createTask.noRelease/, FROM_FEATURE);

    expect(
      releaseChip("common:modals.createTask.noRelease"),
    ).toBeInTheDocument();
    enterTitle("Card form");
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(sentReleases()).toEqual([null]);
  });

  it("clears the release when the project changes", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await pickRelease(/^2\.5/);

    fireEvent.click(screen.getByText("Beta"));
    fireEvent.click(await screen.findByText("Alpha"));

    expect(releaseChip()).toBeInTheDocument();
    enterTitle("Card form");
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(sentReleases()).toEqual(["follow"]);
  });

  it("keeps the release for the next task with Create more", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await pickRelease(/^2\.5/);
    fireEvent.click(
      screen.getByLabelText("common:modals.createTask.createMore"),
    );
    enterTitle("Card form");
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    await vi.waitFor(() =>
      expect(
        screen.getByPlaceholderText(
          "common:modals.createTask.taskTitlePlaceholder",
        ),
      ).toHaveValue(""),
    );

    expect(releaseChip("2.5")).toBeInTheDocument();
    enterTitle("Card errors");
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));
    expect(sentReleases()).toEqual(["r25", "r25"]);
  });

  it("gives an explicit release only to the new leaf work", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await pickRelease(/^2\.5/);
    await chooseNewFeature("Payments");
    enterTitle("Card form");
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));
    expect(sentRequests()).toEqual([
      { title: "Payments", type: "feature", featureId: undefined },
      { title: "Card form", type: "task", featureId: "feature-1" },
    ]);
    expect(sentReleases()).toEqual(["follow", "r25"]);
  });

  it("leaves a new feature and its task out of releases unless one is picked", async () => {
    render(<CreateTaskModal open onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    await chooseNewFeature("Payments");
    enterTitle("Card form");
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledTimes(2));
    expect(sentReleases()).toEqual(["follow", "follow"]);
  });

  it("omits all planning controls and fields when creating a Feature", async () => {
    render(
      <CreateTaskModal
        open
        type="feature"
        projectId="project-2"
        releaseId="r24"
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );
    expect(
      screen.queryByRole("button", {
        name: "common:modals.createTask.release",
      }),
    ).not.toBeInTheDocument();
    fireEvent.change(
      screen.getByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
      { target: { value: "Knowledge" } },
    );
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    for (const key of [
      "status",
      "priority",
      "userId",
      "releaseId",
      "startDate",
      "dueDate",
    ])
      expect(createTask.mock.calls[0][0]).not.toHaveProperty(key);
  });
  it("starts in a preset release, which counts as no unsaved input", async () => {
    const onClose = vi.fn();
    render(
      <CreateTaskModal
        open
        projectId="project-2"
        releaseId="r24"
        onClose={onClose}
      />,
      { wrapper: createWrapper() },
    );

    expect(releaseChip("2.4")).toBeInTheDocument();
    fireEvent.click(screen.getByText("common:actions.cancel"));

    expect(onClose).toHaveBeenCalledOnce();
    expect(
      screen.queryByText("common:modals.createTask.discardTitle"),
    ).toBeNull();
  });

  it("creates the task in a preset release", async () => {
    render(
      <CreateTaskModal
        open
        projectId="project-2"
        releaseId="r24"
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );

    enterTitle("Card form");
    submit();

    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(sentReleases()).toEqual(["r24"]);
  });

  it("treats a picked release as unsaved input", async () => {
    render(<CreateTaskModal open projectId="project-2" onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await pickRelease(/^2\.5/);

    fireEvent.click(screen.getByText("common:actions.cancel"));

    expect(
      await screen.findByText("common:modals.createTask.discardTitle"),
    ).toBeInTheDocument();
  });
});

describe("CreateTaskModal Feature composition", () => {
  const featureTitle = (value = "Feature with work") =>
    fireEvent.change(
      screen.getByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
      { target: { value } },
    );
  const draft = () =>
    JSON.parse(
      screen.getByTestId("feature-composition-state").textContent!,
    ) as import("./create-task/feature-composition").FeatureCompositionDraft;
  const addMilestone = () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Add milestone draft" }),
    );
  const addNew = () =>
    fireEvent.click(screen.getByRole("button", { name: "Add new draft" }));

  it("defaults every milestone to the current release page before inherited Feature context", () => {
    useLocation.mockReturnValue({
      pathname:
        "/dashboard/workspace/workspace-1/project/project-1/releases/r25",
      search: { originReleaseId: "r24" },
    });
    render(
      <TaskReleaseOriginProvider
        origin={{ projectId: "project-1", releaseId: "r24" }}
      >
        <CreateTaskModal
          open
          type="feature"
          projectId="project-1"
          onClose={vi.fn()}
        />
      </TaskReleaseOriginProvider>,
      { wrapper: createWrapper() },
    );
    addMilestone();
    expect(draft().milestones[0].releaseId).toBe("r25");
    fireEvent.change(
      screen.getByRole("combobox", { name: "Milestone release" }),
      { target: { value: "" } },
    );
    addMilestone();
    expect(draft().milestones.map((milestone) => milestone.releaseId)).toEqual([
      null,
      "r25",
    ]);
  });

  it("submits the Feature, milestones, existing links and Task/Bug drafts in one request", async () => {
    const onClose = vi.fn();
    render(
      <CreateTaskModal
        open
        type="feature"
        projectId="project-1"
        originReleaseId="r24"
        onClose={onClose}
      />,
      { wrapper: createWrapper() },
    );
    featureTitle();
    addMilestone();
    expect(
      screen.queryByRole("combobox", { name: "New work release" }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Link existing work" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Place existing work in milestone" }),
    );
    addNew();
    fireEvent.click(screen.getByRole("button", { name: "Add new bug draft" }));
    expect(createTask).not.toHaveBeenCalled();
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "feature",
        featureComposition: {
          milestones: [
            {
              key: "m1",
              title: "Launch",
              leadId: null,
              priority: "no-priority",
              releaseId: "r24",
            },
          ],
          existingTasks: [{ id: "existing", milestoneKey: "m1" }],
          newTasks: [
            { title: "Draft Task", type: "task", milestoneKey: "m1" },
            { title: "Draft Bug", type: "bug", milestoneKey: "m1" },
          ],
        },
      }),
    );
    expect(createTask.mock.calls[0][0]).not.toHaveProperty("releaseId");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("retains the complete draft after a failed save and retries the same hierarchy", async () => {
    createTask.mockRejectedValueOnce(
      new Error("Required field has no default"),
    );
    const onClose = vi.fn();
    render(
      <CreateTaskModal
        open
        type="feature"
        projectId="project-1"
        onClose={onClose}
      />,
      { wrapper: createWrapper() },
    );
    featureTitle();
    addMilestone();
    fireEvent.click(screen.getByRole("button", { name: "Link existing work" }));
    addNew();
    submit();
    await vi.waitFor(() =>
      expect(
        screen.getByRole("button", {
          name: "common:modals.createTask.createButtonFeature",
        }),
      ).not.toBeDisabled(),
    );
    expect(draft().milestones).toHaveLength(1);
    expect(draft().existingTasks).toHaveLength(1);
    expect(draft().newTasks).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    submit();
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(createTask.mock.calls[1]).toEqual(createTask.mock.calls[0]);
  });

  it("rejects blank child titles without discarding the draft", () => {
    render(
      <CreateTaskModal
        open
        type="feature"
        projectId="project-1"
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );
    featureTitle();
    addMilestone();
    addNew();
    fireEvent.click(screen.getByRole("button", { name: "Blank draft title" }));
    expect(
      screen.getByRole("button", {
        name: "common:modals.createTask.createButtonFeature",
      }),
    ).toBeDisabled();
    submit();
    expect(createTask).not.toHaveBeenCalled();
    expect(draft().newTasks[0].title).toBe(" ");
  });

  it("treats hierarchy-only drafts as unsaved and cancels without writing records", async () => {
    const onClose = vi.fn();
    render(
      <CreateTaskModal
        open
        type="feature"
        projectId="project-1"
        onClose={onClose}
      />,
      { wrapper: createWrapper() },
    );
    addMilestone();
    addNew();
    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.cancel" }),
    );
    expect(
      await screen.findByText("common:modals.createTask.discardTitleFeature"),
    ).toBeInTheDocument();
    expect(createTask).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", {
        name: "common:modals.createTask.discardButtonFeature",
      }),
    );
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("confirms type changes before clearing composition and preserves Feature text", async () => {
    render(
      <CreateTaskModal
        open
        type="feature"
        projectId="project-1"
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );
    featureTitle("Keep the title");
    fireEvent.change(screen.getByTestId("description-editor"), {
      target: { value: "Keep the description" },
    });
    addMilestone();
    addNew();
    fireEvent.click(
      screen.getByRole("button", {
        name: "common:modals.createTask.type common:modals.createTask.typeFeature",
      }),
    );
    fireEvent.click(
      await screen.findByRole("menuitemradio", {
        name: "common:modals.createTask.typeTask",
      }),
    );
    expect(
      await screen.findByText("tasks:featureComposer.contextChangeTitle"),
    ).toBeInTheDocument();
    expect(createTask).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "common:actions.cancel",
      }),
    );
    expect(draft().milestones).toHaveLength(1);
    expect(draft().newTasks).toHaveLength(1);
    fireEvent.click(
      screen.getByRole("button", {
        name: "common:modals.createTask.type common:modals.createTask.typeFeature",
      }),
    );
    fireEvent.click(
      await screen.findByRole("menuitemradio", {
        name: "common:modals.createTask.typeTask",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "tasks:featureComposer.contextChangeConfirm",
      }),
    );
    expect(
      screen.getByPlaceholderText(
        "common:modals.createTask.taskTitlePlaceholder",
      ),
    ).toHaveValue("Keep the title");
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(createTask.mock.calls[0][0]).toMatchObject({
      type: "task",
      description: "Keep the description",
    });
    expect(createTask.mock.calls[0][0]).not.toHaveProperty(
      "featureComposition",
    );
  });

  it("confirms project changes and clears all project-bound hierarchy state", async () => {
    render(<CreateTaskModal open type="feature" onClose={vi.fn()} />, {
      wrapper: createWrapper(),
    });
    await chooseBeta();
    featureTitle("Keep the knowledge");
    addMilestone();
    addNew();
    fireEvent.click(screen.getByRole("button", { name: "Beta" }));
    fireEvent.click(await screen.findByRole("button", { name: "Alpha" }));
    expect(
      await screen.findByText("tasks:featureComposer.contextChangeTitle"),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "tasks:featureComposer.contextChangeConfirm",
      }),
    );
    expect(
      screen.getByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
    ).toHaveValue("Keep the knowledge");
    expect(draft()).toEqual({
      milestones: [],
      existingTasks: [],
      newTasks: [],
      unassignedReleaseId: null,
    });
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(createTask.mock.calls[0][0]).toMatchObject({
      type: "feature",
      projectId: "project-1",
    });
  });

  it("creates the Feature without child controls when task-update permission is absent", async () => {
    canManageFeature = false;
    render(
      <CreateTaskModal
        open
        type="feature"
        projectId="project-1"
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );
    expect(
      screen.queryByRole("button", { name: "Add milestone draft" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Link existing work" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add new draft" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Add new bug draft" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "New work release" }),
    ).not.toBeInTheDocument();
    featureTitle();
    submit();
    await vi.waitFor(() => expect(createTask).toHaveBeenCalledOnce());
    expect(createTask.mock.calls[0][0]).not.toHaveProperty(
      "featureComposition",
    );
  });

  it("keeps hierarchy scrolling separate from the fixed form actions", () => {
    render(
      <CreateTaskModal
        open
        type="feature"
        projectId="project-1"
        onClose={vi.fn()}
      />,
      { wrapper: createWrapper() },
    );
    addMilestone();
    addNew();
    const dialog = screen.getByRole("dialog");
    // Focus may scroll overflow-hidden containers, moving fixed form actions.
    expect(dialog).toHaveClass("overflow-clip");
    expect(dialog).not.toHaveClass("overflow-hidden");
    const hierarchy = screen.getByTestId("feature-composition-state");
    const scrollBody = hierarchy.closest(".overflow-y-auto");
    // A native fieldset does not scroll its anonymous content box reliably.
    expect(scrollBody?.tagName).toBe("DIV");
    expect(scrollBody).toContainElement(
      screen.getByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
    );
    expect(scrollBody).not.toContainElement(
      screen.getByRole("button", { name: "common:actions.cancel" }),
    );
    expect(scrollBody).not.toContainElement(
      screen.getByRole("button", {
        name: "common:modals.createTask.createButtonFeature",
      }),
    );
  });

  it("freezes the form and resets the entire hierarchy after Create more", async () => {
    let resolveSave!: (value: Awaited<ReturnType<typeof createTask>>) => void;
    createTask.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }),
    );
    const onClose = vi.fn();
    render(
      <CreateTaskModal
        open
        type="feature"
        projectId="project-1"
        originReleaseId="r24"
        onClose={onClose}
      />,
      { wrapper: createWrapper() },
    );
    featureTitle();
    addMilestone();
    addNew();
    fireEvent.change(
      screen.getByRole("combobox", { name: "Milestone release" }),
      { target: { value: "r25" } },
    );
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "common:modals.createTask.createMore",
      }),
    );
    submit();
    expect(
      screen.getByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
    ).toBeDisabled();
    expect(screen.getByTestId("description-editor")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "common:actions.cancel" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("checkbox", {
        name: "common:modals.createTask.createMore",
      }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Add new draft" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("combobox", { name: "Milestone release" }),
    ).toBeDisabled();
    expect(createTask.mock.calls[0][0]).toMatchObject({
      featureComposition: {
        milestones: [expect.objectContaining({ releaseId: "r25" })],
        newTasks: [expect.objectContaining({ milestoneKey: "m1" })],
      },
    });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    await act(async () =>
      resolveSave({
        id: "feature-more",
        title: "Feature with work",
        status: null,
        type: "feature",
        projectId: "project-1",
        createdAt: "2026-10-21T00:00:00.000Z",
      }),
    );
    expect(draft()).toEqual({
      milestones: [],
      existingTasks: [],
      newTasks: [],
      unassignedReleaseId: "r24",
    });
    expect(
      screen.getByPlaceholderText(
        "common:modals.createTask.featureTitlePlaceholder",
      ),
    ).toHaveValue("");
    expect(
      screen.queryByRole("button", { name: "Add new draft" }),
    ).not.toBeInTheDocument();
    addMilestone();
    expect(draft().milestones[0].releaseId).toBe("r24");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("waits for fresh origin resolution, offers retry, and snapshots manual release overrides", () => {
    releasesFetching = true;
    const props = {
      open: true,
      type: "feature" as const,
      projectId: "project-1",
      originReleaseId: "r24",
      onClose: vi.fn(),
    };
    const { rerender } = render(<CreateTaskModal {...props} />, {
      wrapper: createWrapper(),
    });
    featureTitle();
    expect(
      screen.queryByRole("region", { name: "Feature composer" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "common:modals.createTask.createButtonFeature",
      }),
    ).toBeDisabled();
    releasesFetching = false;
    releasesError = true;
    rerender(<CreateTaskModal {...props} />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "tasks:featureComposer.releaseContextError",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "common:error.tryAgain" }),
    );
    expect(refetchReleases).toHaveBeenCalledOnce();
    releasesError = false;
    rerender(<CreateTaskModal {...props} />);
    expect(draft().unassignedReleaseId).toBe("r24");
    addMilestone();
    expect(draft().milestones[0].releaseId).toBe("r24");
    fireEvent.change(
      screen.getByRole("combobox", { name: "Milestone release" }),
      { target: { value: "" } },
    );
    releasesFetching = true;
    releasesError = true;
    rerender(<CreateTaskModal {...props} />);
    expect(draft().milestones[0].releaseId).toBeNull();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each(["deleted", "foreign-project"])(
    "defaults to No release for a %s origin",
    (kind) => {
      if (kind === "deleted") releases = [];
      else
        releases = releases?.map((release) => ({
          ...release,
          projectId: "project-2",
        }));
      render(
        <CreateTaskModal
          open
          type="feature"
          projectId="project-1"
          originReleaseId="r24"
          onClose={vi.fn()}
        />,
        { wrapper: createWrapper() },
      );
      expect(draft().unassignedReleaseId).toBeNull();
      addMilestone();
      expect(draft().milestones[0].releaseId).toBeNull();
    },
  );
});
