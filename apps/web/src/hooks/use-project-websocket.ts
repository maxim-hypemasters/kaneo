import { invalidateMyWork } from "@/lib/invalidate-my-work";
import { invalidateWorkLinkCandidates } from "@/lib/invalidate-work-link-candidates";
import { applyBoardReorder } from "@/components/kanban-board/apply-reorder";
import {
  getBoardCacheVersion,
  markBoardCacheChanged,
} from "@/lib/board-cache-version";
import { windowId } from "@kaneo/libs";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { getApiUrl } from "@/fetchers/get-api-url";
import { authClient } from "@/lib/auth-client";
import { evictProjectCache } from "@/lib/evict-project-cache";
import getTask from "@/fetchers/task/get-task";
import getLabelsByTask from "@/fetchers/label/get-labels-by-task";
import getExternalLinks from "@/fetchers/external-link/get-external-links";
import type { ResumePreview } from "@/fetchers/integration-sync/types";
import { patchBoardTask } from "@/lib/patch-board-task";
import { releasesKey } from "@/hooks/queries/release/use-get-releases";
import { featureWorkspaceKey } from "@/hooks/queries/feature/use-feature-workspace";
import { projectDocumentCommentsKey } from "@/hooks/queries/document-comment/document-comment-keys";
import { projectDocumentsKey } from "@/hooks/queries/project-document/project-document-keys";
import { projectLinksKey } from "@/hooks/queries/project-link/project-links-key";
import type { TaskAgent } from "@/fetchers/agent/get-task-agent";
import { agentKeys } from "@/hooks/queries/agent/agent-keys";
import { invalidateTestCaseSuggestions } from "@/hooks/queries/agent/invalidate-test-case-suggestions";
import {
  testCaseCommentThreadsKey,
  testCasesKey,
} from "@/hooks/queries/test-case/test-case-keys";
import type { ProjectWithTasks } from "@/types/project";
import {
  hasSyncTaskSample,
  patchSyncTaskTitles,
} from "@/lib/patch-sync-task-titles";

export function getWsUrl(projectId: string) {
  const base = getApiUrl("ws");
  const wsBase = base.replace(/^http/, "ws");
  return `${wsBase}/${encodeURIComponent(projectId)}?windowId=${encodeURIComponent(windowId)}`;
}

const MAX_RETRIES = 5;
const BASE_DELAY = 1000; // 1 second

// Cloudflare closes idle WebSocket connections after 100 seconds of no traffic.
// We send a lightweight ping every 30 seconds to keep the connection alive.
const WS_PING_INTERVAL_MS = 30_000;

// Task messages only mark the release list stale, so task views don't read it
// again on every edit. The independently fetched detail chart can refresh
// without reloading the release list or paginated board.
const RELEASE_PROGRESS_MESSAGES = [
  "TASK_CREATED",
  "TASK_UPDATED",
  "TASK_DELETED",
  "TASK_MOVED",
  "TASKS_REORDERED",
  "PROJECT_UPDATED",
];
// Release edits in quick succession share one refresh of the list.
const RELEASES_REFRESH_DELAY_MS = 300;
// A list read this recently, while the socket was down, needs no second read
// when it connects: views fetch it on mount just before their socket opens.
const RELEASES_RECENT_MS = 5_000;

export function useProjectWebSocket(projectId: string) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { data: session } = authClient.useSession();

  useEffect(() => {
    if (!projectId || !session?.user?.id) return;

    // Each effect owns its sockets and timers. Late events from an old project
    // or session must not alter the next effect's connection or reconnect it.
    let disposed = false;
    let needsReconcile = false;
    let flushQueued = false;
    const taskVersions = new Map<string, number>();
    const titleVersions = new Map<string, number>();
    const refreshingTasks = new Set<string>();
    let burstReconcileTimer: ReturnType<typeof setTimeout> | null = null;
    function reconcileBurst() {
      if (burstReconcileTimer !== null) clearTimeout(burstReconcileTimer);
      else markBoardCacheChanged(queryClient, projectId);
      burstReconcileTimer = setTimeout(() => {
        burstReconcileTimer = null;
        if (disposed) return;
        needsReconcile = true;
        flushPending();
      }, 200);
    }
    const pendingMessages = new Map<string, string>();
    let activeSocket: WebSocket | null = null;
    let retries = 0;
    let retryTimeout: ReturnType<typeof setTimeout> | null = null;
    let healthyTimeout: ReturnType<typeof setTimeout> | null = null;
    let requestSequence = 0;
    // The newest read that set each feature card's progress: a feature's own
    // read and its tasks' reads (parentSubtaskCounts) can finish out of order.
    const featureCountVersions = new Map<string, number>();
    let pingInterval: ReturnType<typeof setInterval> | null = null;
    let fallbackInterval: ReturnType<typeof setInterval> | null = null;
    let releasesRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    let milestonesRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    let linkCandidatesRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    function refreshLinkCandidates() {
      if (linkCandidatesRefreshTimer !== null) return;
      linkCandidatesRefreshTimer = setTimeout(() => {
        linkCandidatesRefreshTimer = null;
        if (!disposed) invalidateWorkLinkCandidates(queryClient, projectId);
      }, RELEASES_REFRESH_DELAY_MS);
    }
    // Autosaving documents publish about once a second while someone types,
    // so only that Feature's content refreshes; its issues are unaffected.
    const changedFeatureContent = new Set<string>();
    let featureContentRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    function refreshFeatureContent(featureId: string) {
      changedFeatureContent.add(featureId);
      if (featureContentRefreshTimer !== null) return;
      featureContentRefreshTimer = setTimeout(() => {
        featureContentRefreshTimer = null;
        if (disposed) return;
        for (const id of changedFeatureContent)
          void queryClient.invalidateQueries({
            queryKey: featureWorkspaceKey(projectId, id),
            predicate: (query) => query.queryKey[3] !== "issues",
          });
        changedFeatureContent.clear();
        // The project's Documents tab lists Feature document titles.
        void queryClient.invalidateQueries({
          queryKey: projectDocumentsKey(projectId),
          exact: true,
        });
      }, RELEASES_REFRESH_DELAY_MS);
    }
    // Project pages autosave too; one refresh covers the tree and any open
    // page, whose newer revision the editor then adopts or flags.
    let projectDocumentsRefreshTimer: ReturnType<typeof setTimeout> | null =
      null;
    function refreshProjectDocuments() {
      if (projectDocumentsRefreshTimer !== null) return;
      projectDocumentsRefreshTimer = setTimeout(() => {
        projectDocumentsRefreshTimer = null;
        if (!disposed)
          void queryClient.invalidateQueries({
            queryKey: projectDocumentsKey(projectId),
          });
      }, RELEASES_REFRESH_DELAY_MS);
    }
    // Comment threads have their own key, so a new comment refetches the
    // threads of the documents that are open and never a document's text.
    let documentCommentsRefreshTimer: ReturnType<typeof setTimeout> | null =
      null;
    function refreshDocumentComments() {
      if (documentCommentsRefreshTimer !== null) return;
      documentCommentsRefreshTimer = setTimeout(() => {
        documentCommentsRefreshTimer = null;
        if (!disposed)
          void queryClient.invalidateQueries({
            queryKey: projectDocumentCommentsKey(projectId),
          });
      }, RELEASES_REFRESH_DELAY_MS);
    }
    // Test case lists show linked milestones and bugs, so their changes
    // refresh them too. Only lists on screen refetch. A test case change
    // also refreshes the task views offering test cases.
    let testCasesRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    let testCaseSuggestionsDirty = false;
    function refreshTestCases(testCasesChanged = false) {
      testCaseSuggestionsDirty ||= testCasesChanged;
      if (testCasesRefreshTimer !== null) return;
      testCasesRefreshTimer = setTimeout(() => {
        testCasesRefreshTimer = null;
        if (disposed) return;
        void queryClient.invalidateQueries({
          queryKey: testCasesKey(projectId),
        });
        if (testCaseSuggestionsDirty)
          invalidateTestCaseSuggestions(queryClient);
        testCaseSuggestionsDirty = false;
      }, RELEASES_REFRESH_DELAY_MS);
    }
    // Hermes writes to a thread about once a second while he works. A fetch
    // of it on its way is never cancelled for the next message, or a slow
    // link would never finish one; messages that arrive meanwhile fetch it
    // once more after that.
    const chatsToRefreshAgain = new Set<string>();
    function refreshChat(taskId: string | undefined) {
      const queryKey = taskId ? agentKeys.chat(taskId) : agentKeys.chats;
      const fetching = queryClient.isFetching({ queryKey }) > 0;
      const refreshed = queryClient.invalidateQueries(
        { queryKey },
        { cancelRefetch: false },
      );
      const key = taskId ?? "";
      if (!fetching || chatsToRefreshAgain.has(key)) return;
      chatsToRefreshAgain.add(key);
      void refreshed.finally(() => {
        chatsToRefreshAgain.delete(key);
        if (!disposed)
          void queryClient.invalidateQueries(
            { queryKey },
            { cancelRefetch: false },
          );
      });
    }
    let workflowDirty = false;
    const milestoneOwnersDirty = new Set<string>();
    function refreshMilestones(featureId?: string, workflowChanged = false) {
      if (featureId) milestoneOwnersDirty.add(featureId);
      workflowDirty ||= workflowChanged;
      if (milestonesRefreshTimer !== null) return;
      milestonesRefreshTimer = setTimeout(() => {
        milestonesRefreshTimer = null;
        if (disposed) return;
        void queryClient.invalidateQueries({
          queryKey: ["project-features", projectId],
        });
        void queryClient.invalidateQueries({
          queryKey: ["feature-library", projectId],
        });
        void queryClient.invalidateQueries({
          queryKey: ["feature-milestones", projectId],
        });
        const summaries = queryClient.getQueryData<{ id: string }[]>([
          "project-features",
          projectId,
        ]);
        for (const feature of Array.isArray(summaries) ? summaries : []) {
          void queryClient.invalidateQueries({
            queryKey: ["task-relations", feature.id],
          });
        }
        for (const featureId of milestoneOwnersDirty) {
          void queryClient.invalidateQueries({
            queryKey: ["task-relations", featureId],
          });
        }
        if (workflowDirty) {
          workflowDirty = false;
          void queryClient.invalidateQueries({
            queryKey: ["columns", projectId],
          });
        }
        if (milestoneOwnersDirty.size) {
          const owners = new Set(milestoneOwnersDirty);
          milestoneOwnersDirty.clear();
          const belongs = (data: unknown) => {
            const task = data as
              | { id?: string; projectId?: string; featureId?: string }
              | undefined;
            return (
              task?.projectId === projectId &&
              (owners.has(task.id ?? "") || owners.has(task.featureId ?? ""))
            );
          };
          void queryClient.invalidateQueries({
            queryKey: ["task"],
            predicate: (query) => belongs(query.state.data),
          });
          void queryClient.invalidateQueries({
            queryKey: ["activities"],
            predicate: (query) =>
              belongs(queryClient.getQueryData(["task", query.queryKey[1]])),
          });
        }
      }, RELEASES_REFRESH_DELAY_MS);
    }
    let progressRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    // When release messages stopped arriving: null while connected.
    let offlineSince: number | null = Date.now();
    function refreshReleases() {
      if (releasesRefreshTimer !== null) return;
      releasesRefreshTimer = setTimeout(() => {
        releasesRefreshTimer = null;
        if (!disposed)
          void queryClient.invalidateQueries({
            queryKey: releasesKey(projectId),
          });
      }, RELEASES_REFRESH_DELAY_MS);
    }
    function refreshProgress() {
      if (progressRefreshTimer !== null) return;
      progressRefreshTimer = setTimeout(() => {
        progressRefreshTimer = null;
        if (!disposed)
          void queryClient.invalidateQueries({
            queryKey: ["release-progress", projectId],
          });
      }, RELEASES_REFRESH_DELAY_MS);
    }
    function reconcileMilestoneDetails() {
      void queryClient.invalidateQueries({
        queryKey: ["feature-workspace", projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["project-features", projectId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["feature-library", projectId],
      });
      const belongs = (data: unknown) =>
        (data as { projectId?: string } | undefined)?.projectId === projectId;
      void queryClient.invalidateQueries({
        queryKey: ["task"],
        predicate: (query) => belongs(query.state.data),
      });
      void queryClient.invalidateQueries({
        queryKey: ["activities"],
        predicate: (query) =>
          belongs(queryClient.getQueryData(["task", query.queryKey[1]])),
      });
    }
    function reconcileReleases(since: number) {
      const state = queryClient.getQueryState(releasesKey(projectId));
      if (
        state &&
        state.dataUpdatedAt >= since &&
        Date.now() - state.dataUpdatedAt < RELEASES_RECENT_MS
      )
        return;
      // An in-flight read (a view's mount fetch) answers this too.
      void queryClient.invalidateQueries(
        { queryKey: releasesKey(projectId) },
        { cancelRefetch: false },
      );
    }

    function invalidateDetails(message: {
      type: string;
      taskId?: string;
      sourceTaskId?: string;
      targetTaskId?: string;
      linksChanged?: boolean;
    }) {
      if (["PROJECT_UPDATED", "TASK_LABEL_UPDATED"].includes(message.type)) {
        queryClient.invalidateQueries({
          queryKey: ["integration-sync", projectId],
        });
        queryClient.invalidateQueries({
          queryKey: ["integration-sync-preview", projectId],
        });
      }
      if (message.type === "PROJECT_UPDATED") {
        queryClient.invalidateQueries({ queryKey: ["projects"] });
        queryClient.invalidateQueries({ queryKey: ["labels"] });
        if (message.linksChanged)
          queryClient.invalidateQueries({ queryKey: ["external-links"] });
        return;
      }

      if (message.type === "TASK_RELATION_UPDATED") {
        queryClient.invalidateQueries({
          queryKey: ["project-task-relations", projectId],
        });
        if (message.sourceTaskId) {
          queryClient.invalidateQueries({
            queryKey: ["task", message.sourceTaskId],
          });
          queryClient.invalidateQueries({
            queryKey: ["task-relations", message.sourceTaskId],
          });
        }
        if (message.targetTaskId) {
          queryClient.invalidateQueries({
            queryKey: ["task", message.targetTaskId],
          });
          queryClient.invalidateQueries({
            queryKey: ["task-relations", message.targetTaskId],
          });
        }
        if (!message.sourceTaskId && !message.targetTaskId) {
          queryClient.invalidateQueries({
            queryKey: ["task-relations"],
          });
        }
      } else {
        queryClient.invalidateQueries({
          queryKey: ["task", message.taskId],
        });
        // Joining or leaving a feature announces the task and its features
        // this way; their relation lists show the feature links.
        if (message.type === "TASK_UPDATED" && message.taskId)
          queryClient.invalidateQueries({
            queryKey: ["task-relations", message.taskId],
          });
      }

      if (message.type === "TASK_LABEL_UPDATED") {
        queryClient.invalidateQueries({
          queryKey: ["labels", message.taskId],
        });
      }

      if (
        (message.type === "TASK_UPDATED" || message.type === "TASK_MOVED") &&
        message.taskId
      ) {
        queryClient.invalidateQueries({
          queryKey: ["external-links", message.taskId],
        });
      }

      if (message.type === "COMMENT_UPDATED") {
        queryClient.invalidateQueries({
          queryKey: ["activities", message.taskId],
        });
        queryClient.invalidateQueries({
          queryKey: ["comments", message.taskId],
        });
      }
    }

    function clearPing() {
      if (pingInterval !== null) {
        clearInterval(pingInterval);
        pingInterval = null;
      }
    }

    function connect() {
      if (disposed) return;
      retryTimeout = null;
      const url = getWsUrl(projectId);
      const ws = new WebSocket(url);
      activeSocket = ws;

      ws.onopen = () => {
        if (disposed || activeSocket !== ws) return;
        void queryClient.invalidateQueries({
          queryKey: ["project-schedule", projectId],
        });
        void queryClient.invalidateQueries({ queryKey: ["work-calendars"] });
        // Release events missed while disconnected are not replayed.
        if (offlineSince !== null) {
          reconcileReleases(offlineSince);
          reconcileMilestoneDetails();
          void queryClient.invalidateQueries(
            { queryKey: testCasesKey(projectId) },
            { cancelRefetch: false },
          );
          void queryClient.invalidateQueries(
            { queryKey: testCaseCommentThreadsKey(projectId) },
            { cancelRefetch: false },
          );
          invalidateWorkLinkCandidates(queryClient, projectId, {
            cancelRefetch: false,
          });
          void queryClient.invalidateQueries(
            { queryKey: ["feature-milestones", projectId] },
            { cancelRefetch: false },
          );
          void queryClient.invalidateQueries(
            { queryKey: ["columns", projectId] },
            { cancelRefetch: false },
          );
          void queryClient.invalidateQueries(
            { queryKey: ["release-progress", projectId] },
            { cancelRefetch: false },
          );
          void queryClient.invalidateQueries(
            { queryKey: projectDocumentCommentsKey(projectId) },
            { cancelRefetch: false },
          );
          void queryClient.invalidateQueries(
            { queryKey: agentKeys.tasks },
            { cancelRefetch: false },
          );
          void queryClient.invalidateQueries(
            { queryKey: agentKeys.chats },
            { cancelRefetch: false },
          );
        }
        offlineSince = null;
        needsReconcile = true;
        flushPending();
        if (healthyTimeout !== null) clearTimeout(healthyTimeout);
        healthyTimeout = setTimeout(() => {
          healthyTimeout = null;
          if (disposed || activeSocket !== ws) return;
          retries = 0;
          if (fallbackInterval !== null) {
            clearInterval(fallbackInterval);
            fallbackInterval = null;
          }
        }, WS_PING_INTERVAL_MS);
        // Start keepalive pings to prevent Cloudflare idle timeout (100s)
        clearPing();
        pingInterval = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, WS_PING_INTERVAL_MS);
      };

      ws.onmessage = (event) => {
        if (disposed || activeSocket !== ws) return;
        try {
          const message = JSON.parse(event.data);
          if (message.type === "FEATURE_CONTENT_UPDATED") {
            if (message.featureId) refreshFeatureContent(message.featureId);
            else refreshLinkCandidates();
            return;
          }
          if (message.type === "PROJECT_DOCUMENTS_UPDATED") {
            refreshProjectDocuments();
            return;
          }
          if (message.type === "DOCUMENT_COMMENTS_UPDATED") {
            refreshDocumentComments();
            return;
          }
          if (message.type === "TEST_CASES_UPDATED") {
            refreshTestCases(true);
            return;
          }
          if (message.type === "TEST_CASE_COMMENTS_UPDATED") {
            void queryClient.invalidateQueries({
              queryKey: testCaseCommentThreadsKey(projectId),
            });
            return;
          }
          // Without a taskId the project's agent settings changed, which
          // every open task view reflects.
          if (message.type === "TASK_AGENT_UPDATED") {
            void queryClient.invalidateQueries({
              queryKey: message.taskId
                ? agentKeys.task(message.taskId)
                : agentKeys.tasks,
            });
            return;
          }
          // Only the thread refetches, from its newest entry on; the agent
          // state has its own message. Except for a thread's first line: the
          // agent state says whether there is a thread, which decides whether
          // people who can't write to Hermes see it at all.
          if (message.type === "TASK_AGENT_CHAT_UPDATED") {
            refreshChat(message.taskId);
            if (
              message.taskId &&
              queryClient.getQueryData<TaskAgent>(
                agentKeys.task(message.taskId),
              )?.chat.hasThread === false
            )
              void queryClient.invalidateQueries({
                queryKey: agentKeys.task(message.taskId),
              });
            return;
          }
          if (
            [
              "MILESTONES_UPDATED",
              "RELEASES_UPDATED",
              "TASK_UPDATED",
              "TASK_MOVED",
              "TASK_DELETED",
            ].includes(message.type)
          )
            refreshTestCases();
          if (message.type === "TRIAGE_MEMBERS_UPDATED") {
            void queryClient.invalidateQueries({
              queryKey: ["triage-members", projectId],
            });
            return;
          }
          if (message.type === "PROJECT_LINKS_UPDATED") {
            void queryClient.invalidateQueries({
              queryKey: projectLinksKey(projectId),
            });
            return;
          }
          if (message.type === "COMMENT_UPDATED") refreshLinkCandidates();
          if (message.type === "SCHEDULE_UPDATED") {
            void queryClient.invalidateQueries({
              queryKey: ["project-schedule", projectId],
            });
            void queryClient.invalidateQueries({
              queryKey: ["work-calendars"],
            });
            if (message.schedulePublished) {
              refreshMilestones();
              needsReconcile = true;
              flushPending();
              for (const query of queryClient
                .getQueryCache()
                .findAll({ queryKey: ["task"] })) {
                if (
                  (query.state.data as { projectId?: string } | undefined)
                    ?.projectId === projectId
                )
                  void queryClient.invalidateQueries({
                    queryKey: query.queryKey,
                    exact: true,
                  });
              }
              invalidateMyWork(queryClient);
              void queryClient.invalidateQueries({ queryKey: ["projects"] });
            }
            return;
          }
          if (message.type === "PROJECT_MEMBERS_UPDATED") {
            void queryClient.invalidateQueries({
              predicate: (query) =>
                query.queryKey[0] === "workspace-users" &&
                query.queryKey[2] === "project" &&
                query.queryKey[3] === projectId,
            });
            return;
          }
          if (message.type === "MILESTONES_UPDATED") {
            refreshLinkCandidates();
            refreshReleases();
            refreshProgress();
            refreshMilestones(
              typeof message.featureId === "string"
                ? message.featureId
                : undefined,
            );
            return;
          }
          if (
            RELEASE_PROGRESS_MESSAGES.includes(message.type) ||
            message.type === "TASK_RELATION_UPDATED" ||
            message.type === "TASK_LABEL_UPDATED"
          )
            refreshMilestones(undefined, message.type === "PROJECT_UPDATED");
          if (message.type === "RELEASES_UPDATED") {
            refreshLinkCandidates();
            refreshReleases();
            refreshProgress();
            return;
          }
          if (RELEASE_PROGRESS_MESSAGES.includes(message.type)) {
            if (
              message.type !== "TASKS_REORDERED" ||
              (Array.isArray(message.tasks) &&
                message.tasks.some(
                  (task: { status?: string }) => task.status !== undefined,
                ))
            ) {
              refreshLinkCandidates();
              refreshReleases();
              refreshProgress();
            }
          }
          if (message.type === "TASK_RELATION_UPDATED") {
            refreshLinkCandidates();
            refreshReleases();
          }
          if (
            message.taskId &&
            [
              "TASK_UPDATED",
              "TASK_LABEL_UPDATED",
              "TASK_MOVED",
              "TASK_DELETED",
            ].includes(message.type)
          )
            // An open comparison needs a fresh token; other tasks and closed
            // dialogs must not cause provider reads during routine edits.
            for (const query of queryClient.getQueryCache().findAll({
              queryKey: ["integration-sync-review", projectId],
              type: "active",
            })) {
              const review = query.state.data as ResumePreview | undefined;
              if ((review?.task.id ?? query.meta?.taskId) !== message.taskId)
                continue;
              const filters = { queryKey: query.queryKey, exact: true };
              // Invalidation reuses an initial fetch with no data. Reset it so
              // a pre-edit snapshot cannot become the first displayed token.
              if (!review) void queryClient.resetQueries(filters);
              else void queryClient.invalidateQueries(filters);
            }
          let titleTaskRequest: ReturnType<typeof getTask> | undefined;
          if (
            message.taskId &&
            message.taskTitleChanged &&
            hasSyncTaskSample(queryClient, projectId, message.taskId)
          ) {
            const taskId = message.taskId as string;
            const version = (titleVersions.get(taskId) ?? 0) + 1;
            titleVersions.set(taskId, version);
            // Read titles through the task API, which enforces task-read permission.
            titleTaskRequest = getTask(taskId, "board");
            void titleTaskRequest
              .then((task) => {
                if (
                  !disposed &&
                  activeSocket === ws &&
                  titleVersions.get(taskId) === version &&
                  task.projectId === projectId
                )
                  patchSyncTaskTitles(
                    queryClient,
                    projectId,
                    taskId,
                    task.title,
                  );
              })
              .catch(() => {});
          }
          if (
            ["TASK_CREATED", "TASK_DELETED", "TASK_MOVED"].includes(
              message.type,
            )
          ) {
            queryClient.invalidateQueries({
              queryKey: ["integration-sync", projectId],
            });
            queryClient.invalidateQueries({
              queryKey: ["integration-sync-preview", projectId],
            });
          }
          // A task moved in or out changes which relations lie within the project.
          if (message.type === "TASK_MOVED")
            queryClient.invalidateQueries({
              queryKey: ["project-task-relations", projectId],
            });
          if (message.type === "PROJECT_MOVED") {
            refreshLinkCandidates();
            markBoardCacheChanged(queryClient, projectId);
            for (const queryKey of [
              ["projects"],
              ["project", projectId],
              ["tasks", projectId],
              ["task"],
              ["task-relations"],
              ["external-links"],
            ]) {
              queryClient.invalidateQueries({ queryKey });
            }
            return;
          }
          const boardIsLoading =
            queryClient.getQueryState(["tasks", projectId])?.fetchStatus ===
            "fetching";
          if (boardIsLoading) {
            if (
              [
                "TASK_CREATED",
                "TASK_DELETED",
                "TASK_MOVED",
                "TASKS_REORDERED",
              ].includes(message.type)
            ) {
              // Offset pages can skip unrelated boundary tasks when membership
              // or positions change. Reconcile after this fetch completes.
              needsReconcile = true;
              markBoardCacheChanged(queryClient, projectId);
              const ids =
                message.type === "TASKS_REORDERED"
                  ? Array.isArray(message.tasks)
                    ? message.tasks.map((task: { id: string }) => task.id)
                    : []
                  : message.taskId
                    ? [message.taskId]
                    : [];
              for (const id of ids) {
                queryClient.invalidateQueries({ queryKey: ["task", id] });
                if (message.type === "TASK_MOVED")
                  queryClient.invalidateQueries({
                    queryKey: ["external-links", id],
                  });
              }
              return;
            }
            pendingMessages.set(
              `${message.type}:${message.taskId ?? ""}:${message.sourceTaskId ?? ""}:${message.targetTaskId ?? ""}`,
              event.data,
            );
            return;
          }
          if (message.type === "TASKS_REORDERED") {
            for (const change of Array.isArray(message.tasks)
              ? message.tasks
              : []) {
              queryClient.invalidateQueries({ queryKey: ["task", change.id] });
              taskVersions.set(
                change.id,
                (taskVersions.get(change.id) ?? 0) + 1,
              );
              markBoardCacheChanged(queryClient, projectId, change.id);
            }
            const board = queryClient.getQueryData<ProjectWithTasks>([
              "tasks",
              projectId,
            ]);
            if (!board || !Array.isArray(message.tasks)) {
              void queryClient.invalidateQueries({
                queryKey: ["tasks", projectId],
              });
              return;
            }
            const knownTasks = new Set([
              ...board.columns.flatMap((column) =>
                column.tasks.map((task) => task.id),
              ),
              ...board.plannedTasks.map((task) => task.id),
              ...board.archivedTasks.map((task) => task.id),
              ...(board.triageTasks ?? []).map((task) => task.id),
            ]);
            const statuses = new Set([
              "planned",
              "archived",
              "triage",
              ...board.columns.map((column) => column.slug),
            ]);
            if (
              message.tasks.some(
                (change: { id: string; status?: string }) =>
                  !knownTasks.has(change.id) ||
                  (change.status && !statuses.has(change.status)),
              )
            ) {
              markBoardCacheChanged(queryClient, projectId);
              void queryClient.invalidateQueries({
                queryKey: ["tasks", projectId],
              });
            }
            queryClient.setQueryData(
              ["tasks", projectId],
              applyBoardReorder(board, message.tasks),
            );
            return;
          }
          if (
            message.type === "TASK_UPDATED" ||
            message.type === "TASK_CREATED" ||
            message.type === "TASK_DELETED" ||
            message.type === "TASK_LABEL_UPDATED" ||
            message.type === "TASK_MOVED" ||
            message.type === "TASK_RELATION_UPDATED" ||
            message.type === "COMMENT_UPDATED" ||
            message.type === "PROJECT_UPDATED"
          ) {
            if (
              message.type === "PROJECT_UPDATED" ||
              message.type === "TASK_RELATION_UPDATED"
            ) {
              markBoardCacheChanged(queryClient, projectId);
              void queryClient.invalidateQueries({
                queryKey: ["tasks", projectId],
              });
            } else if (!message.taskId && message.type !== "COMMENT_UPDATED") {
              markBoardCacheChanged(queryClient, projectId);
              void queryClient.invalidateQueries({
                queryKey: ["tasks", projectId],
              });
            } else if (message.taskId && message.type !== "COMMENT_UPDATED") {
              const taskId = message.taskId as string;
              const sequence = ++requestSequence;
              const version = (taskVersions.get(taskId) ?? 0) + 1;
              taskVersions.set(taskId, version);
              markBoardCacheChanged(queryClient, projectId, taskId);
              const boardVersion = getBoardCacheVersion(
                queryClient,
                projectId,
                taskId,
              );
              if (message.type === "TASK_DELETED") {
                queryClient.setQueryData<ProjectWithTasks>(
                  ["tasks", projectId],
                  (board) =>
                    board ? (patchBoardTask(board, taskId) ?? board) : board,
                );
              } else if (!queryClient.getQueryData(["tasks", projectId])) {
                // Calendar, backlog and detail-only views have no board to
                // patch. Their active detail queries are invalidated below.
              } else if (
                refreshingTasks.size >= 4 ||
                refreshingTasks.has(taskId) ||
                burstReconcileTimer !== null
              ) {
                reconcileBurst();
              } else {
                refreshingTasks.add(taskId);
                void Promise.all([
                  titleTaskRequest ?? getTask(taskId, "board"),
                  getLabelsByTask({ taskId }),
                  getExternalLinks(taskId),
                ])
                  .then(([task, labels, externalLinks]) => {
                    if (
                      disposed ||
                      activeSocket !== ws ||
                      taskVersions.get(taskId) !== version
                    )
                      return;
                    if (
                      getBoardCacheVersion(queryClient, projectId, taskId) !==
                      boardVersion
                    ) {
                      void queryClient.invalidateQueries({
                        queryKey: ["tasks", projectId],
                      });
                      return;
                    }
                    const staleOwnCounts =
                      (featureCountVersions.get(taskId) ?? 0) > sequence;
                    if (task.projectId === projectId)
                      patchSyncTaskTitles(
                        queryClient,
                        projectId,
                        taskId,
                        task.title,
                      );
                    const {
                      subtaskCounts,
                      parentSubtaskCounts = [],
                      ...taskFields
                    } = task;
                    if (staleOwnCounts)
                      void queryClient.invalidateQueries({
                        queryKey: ["tasks", projectId],
                      });
                    else featureCountVersions.set(taskId, sequence);
                    queryClient.setQueryData<ProjectWithTasks>(
                      ["tasks", projectId],
                      (board) =>
                        board
                          ? (patchBoardTask(board, taskId, {
                              ...taskFields,
                              ...(!staleOwnCounts ? { subtaskCounts } : {}),
                              labels,
                              externalLinks: externalLinks.map((link) => ({
                                ...link,
                                metadata:
                                  link.metadata &&
                                  typeof link.metadata === "object" &&
                                  !Array.isArray(link.metadata)
                                    ? link.metadata
                                    : null,
                              })),
                            }) ?? board)
                          : board,
                    );
                    // The task's feature, whose card shows its progress.
                    for (const progress of parentSubtaskCounts) {
                      if (
                        (featureCountVersions.get(progress.taskId) ?? 0) >
                        sequence
                      ) {
                        void queryClient.invalidateQueries({
                          queryKey: ["tasks", projectId],
                        });
                        continue;
                      }
                      featureCountVersions.set(progress.taskId, sequence);
                      queryClient.setQueryData<ProjectWithTasks>(
                        ["tasks", projectId],
                        (board) =>
                          board
                            ? (patchBoardTask(board, progress.taskId, {
                                projectId,
                                subtaskCounts: {
                                  completed: progress.completed,
                                  total: progress.total,
                                },
                              }) ?? board)
                            : board,
                      );
                    }
                  })
                  .catch(() => {
                    if (
                      !disposed &&
                      activeSocket === ws &&
                      taskVersions.get(taskId) === version
                    )
                      void queryClient.invalidateQueries({
                        queryKey: ["tasks", projectId],
                      });
                  })
                  .finally(() => refreshingTasks.delete(taskId));
              }
            }

            invalidateDetails(message);
          }
        } catch {
          // Ignore malformed messages
        }
      };

      ws.onclose = (event) => {
        if (disposed || activeSocket !== ws) return;
        offlineSince ??= Date.now();
        clearPing();
        if (healthyTimeout !== null) {
          clearTimeout(healthyTimeout);
          healthyTimeout = null;
        }
        activeSocket = null;

        if (
          event?.code === 1008 &&
          event.reason === "Workspace access revoked"
        ) {
          disposed = true;
          void queryClient.cancelQueries();
          queryClient.clear();
          void navigate({ to: "/dashboard" });
          return;
        }

        if (event?.code === 1008 && event.reason === "Project access revoked") {
          disposed = true;
          const workspaceId = queryClient
            .getQueryCache()
            .findAll({ queryKey: ["projects"] })
            .find((query) => query.queryKey[2] === projectId)?.queryKey[1];
          void Promise.resolve(
            typeof workspaceId === "string"
              ? navigate({
                  to: "/dashboard/workspace/$workspaceId",
                  params: { workspaceId },
                })
              : navigate({ to: "/dashboard" }),
          ).finally(() => {
            evictProjectCache(queryClient, projectId);
            void queryClient.invalidateQueries({ queryKey: ["projects"] });
          });
          return;
        }

        if (retries < MAX_RETRIES) {
          const delay = BASE_DELAY * 2 ** retries; // 1s, 2s, 4s, 8s, 16s
          retries += 1;
          retryTimeout = setTimeout(connect, delay);
        } else if (fallbackInterval === null) {
          // Refresh only when realtime delivery could not reconnect.
          fallbackInterval = setInterval(() => {
            void queryClient.invalidateQueries({
              queryKey: ["project-schedule", projectId],
            });
            void queryClient.invalidateQueries({
              queryKey: ["work-calendars"],
            });
            reconcileMilestoneDetails();
            invalidateWorkLinkCandidates(queryClient, projectId);
            void queryClient.invalidateQueries({
              queryKey: ["feature-milestones", projectId],
            });
            void queryClient.invalidateQueries({
              queryKey: ["columns", projectId],
            });
            void queryClient.invalidateQueries({
              queryKey: ["tasks", projectId],
            });
            void queryClient.invalidateQueries({
              queryKey: ["project-task-relations", projectId],
            });
            void queryClient.invalidateQueries({
              queryKey: releasesKey(projectId),
            });
            void queryClient.invalidateQueries({
              queryKey: ["release-progress", projectId],
            });
          }, 30_000);
          flushPending();
        }
      };
    }
    connect();
    function flushPending() {
      if (
        disposed ||
        flushQueued ||
        queryClient.getQueryState(["tasks", projectId])?.fetchStatus ===
          "fetching"
      )
        return;
      flushQueued = true;
      queueMicrotask(() => {
        flushQueued = false;
        if (
          disposed ||
          (!activeSocket && fallbackInterval === null) ||
          queryClient.getQueryState(["tasks", projectId])?.fetchStatus ===
            "fetching"
        )
          return;
        if (needsReconcile) {
          needsReconcile = false;
          markBoardCacheChanged(queryClient, projectId);
          void queryClient.invalidateQueries({
            queryKey: ["tasks", projectId],
          });
          // Relation events missed while disconnected are not replayed either.
          void queryClient.invalidateQueries({
            queryKey: ["project-task-relations", projectId],
          });
        }
        const messages = Array.from(pendingMessages.values());
        pendingMessages.clear();
        for (const data of messages) {
          if (activeSocket)
            activeSocket.onmessage?.(new MessageEvent("message", { data }));
          else {
            // Fallback polling repairs the board; queued detail events still
            // need to refresh their own caches after pagination finishes.
            try {
              invalidateDetails(JSON.parse(data));
            } catch {
              /* Malformed message. */
            }
          }
        }
      });
    }
    const unsubscribe = queryClient.getQueryCache().subscribe(({ query }) => {
      if (
        query.queryKey[0] === "tasks" &&
        query.queryKey[1] === projectId &&
        query.state.fetchStatus === "idle"
      )
        flushPending();
    });

    return () => {
      unsubscribe();
      if (healthyTimeout !== null) clearTimeout(healthyTimeout);
      pendingMessages.clear();
      if (burstReconcileTimer !== null) clearTimeout(burstReconcileTimer);
      if (releasesRefreshTimer !== null) clearTimeout(releasesRefreshTimer);
      if (progressRefreshTimer !== null) clearTimeout(progressRefreshTimer);
      disposed = true;
      clearPing();
      if (fallbackInterval !== null) clearInterval(fallbackInterval);
      if (milestonesRefreshTimer !== null) clearTimeout(milestonesRefreshTimer);
      if (linkCandidatesRefreshTimer !== null)
        clearTimeout(linkCandidatesRefreshTimer);
      if (featureContentRefreshTimer !== null)
        clearTimeout(featureContentRefreshTimer);
      if (projectDocumentsRefreshTimer !== null)
        clearTimeout(projectDocumentsRefreshTimer);
      if (documentCommentsRefreshTimer !== null)
        clearTimeout(documentCommentsRefreshTimer);
      if (testCasesRefreshTimer !== null) clearTimeout(testCasesRefreshTimer);
      if (retryTimeout !== null) {
        clearTimeout(retryTimeout);
      }
      activeSocket?.close();
    };
  }, [projectId, session?.user?.id, queryClient, navigate]);
}
