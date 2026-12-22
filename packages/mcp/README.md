# HypeHub MCP server

[`@kaneo/mcp`](https://www.npmjs.com/package/@kaneo/mcp) is the official MCP (Model Context Protocol) server for [HypeHub](https://kaneo.app), the open source project management platform. It is maintained in the [usekaneo/kaneo](https://github.com/usekaneo/kaneo) monorepo and published to npm by the HypeHub team.

It runs over stdio, signs in with HypeHub's device flow, and then calls the HypeHub API with a bearer token. The package lives in `packages/mcp` in this monorepo and exposes the `kaneo-mcp` CLI.

> **Tip:** Every HypeHub instance also ships a built-in HTTP MCP endpoint at `/api/mcp`. If your MCP client supports Streamable HTTP transport (e.g. Claude Code), you can connect directly without this package. See the [MCP docs](https://kaneo.app/docs/core/integrations/mcp) for details.

## Prerequisites

- Node.js 24+
- A running HypeHub API (for example `http://localhost:1337`) and web app (for device approval UI).

HypeHub allows `kaneo-cli` and `kaneo-mcp` by default, so you usually do not need extra server configuration.

If you want to run this server with a different client ID, allow it on the HypeHub server:

```bash
DEVICE_AUTH_CLIENT_IDS=kaneo-cli,kaneo-mcp,your-client-id
```

## Environment

| Variable | Description |
|----------|-------------|
| `KANEO_API_URL` | HypeHub API origin (default `http://localhost:1337`). Do not include `/api`. |
| `KANEO_MCP_CLIENT_ID` | Device-flow client id (default `kaneo-mcp`). Must match `DEVICE_AUTH_CLIENT_IDS` on the server. |
| `KANEO_API_KEY` | **Optional.** A HypeHub API key (create one under Settings → Account → Developer). When set, the server authenticates with it as a Bearer token and skips the interactive device flow. Use this for headless/Docker setups. |

## Install

**Recommended (no global install):** run the interactive installer with npx:

```bash
npx @kaneo/mcp
```

npm downloads the package, then an **interactive menu** (arrow keys + Enter) asks **where** to register the server (Cursor user-wide, Cursor project, Claude Desktop, or a custom JSON path). It then merges a `mcpServers` entry that points at this package’s `dist/index.js` with your current Node binary.

In a normal terminal, `npx @kaneo/mcp` and `kaneo-mcp` with no subcommand both start the installer. When the process is **not** attached to a TTY (for example when Cursor launches the MCP server with a pipe), the same entry runs the stdio MCP server instead.

To run the server manually from a shell (for example to debug stdio), use:

```bash
npx @kaneo/mcp serve
```

If you prefer a global install:

```bash
npm install -g @kaneo/mcp
kaneo-mcp
```

(`kaneo-mcp install` is the same installer with an explicit subcommand.)

Non-interactive example (Cursor user config, skip overwrite prompts):

```bash
kaneo-mcp install --target cursor-user -y
```

Point at a self-hosted API when generating the config:

```bash
kaneo-mcp install --target cursor-user -y --api-url https://kaneo.example.com
```

See all options:

```bash
kaneo-mcp install --help
```

If you are currently inside the local `packages/mcp` package directory, npm may resolve the local workspace package instead of the published one and fail to expose the bin. In that case, either run `npx` from outside `packages/mcp`, or use a local build:

```bash
node dist/index.js
```

The published package includes `dist/`. `prepublishOnly` runs the build before publish.

## Develop from source

From the repo root:

```bash
pnpm install
pnpm --filter @kaneo/mcp run build
pnpm --filter @kaneo/mcp run start
pnpm --filter @kaneo/mcp run test
```

Or run it from the package directory:

```bash
pnpm -C packages/mcp run build
```

The CLI entry points to `./dist/index.js`. Use `npx @kaneo/mcp` or `kaneo-mcp` after a global install so your IDE config points at the resolved path.

## Authentication

On the first tool call that needs HypeHub, the server:

1. Requests a device code from `POST /api/auth/device/code`
2. Prints the verification URL and user code to `stderr`
3. Tries to open the browser
4. Polls `POST /api/auth/device/token` until approved
5. Stores the access token at `~/.config/kaneo-mcp/credentials.json` with mode `0600`

### Non-interactive (API key)

For headless or sandboxed environments where opening a browser is impractical, set `KANEO_API_KEY` to a key created under Settings → Account → Developer. The server sends it as a Bearer token on every request and skips the device flow entirely, so no token is cached to disk.

## Tools

The server registers 116 tools:

- Session: `whoami`, `list_workspaces`, `list_workspace_members`, `list_notifications`
- Teams: `list_teams`
- My work: `list_my_tasks`, `list_workspace_activity`
- Search: `search`
- Projects: `list_projects`, `get_project`, `create_project`, `update_project`, `update_project_details`, `list_project_columns`, `list_custom_fields`, `list_project_links`
- Project pages: `list_project_pages`, `get_project_page`, `create_project_page`, `update_project_page`
- Tasks: `list_tasks`, `get_task`, `get_task_by_ticket_id`, `create_task`, `duplicate_task`, `update_task`, `delete_task`, `move_task`, `update_task_status`, `update_task_assignee`, `update_task_estimate`, `update_task_due_date`, `list_task_activity`
- Task details: `get_task_description`, `update_task_description`, `get_task_custom_fields`, `set_task_custom_field_value`, `list_task_external_links`, `create_task_external_link`
- Triage: `accept_triage_task`, `decline_triage_task`
- Features: `list_features`, `archive_feature`, `set_task_feature`, `set_task_type`, `list_feature_issues`, `list_feature_activity`, `get_latest_feature_update`, `post_feature_update`
- Feature documents: `list_feature_documents`, `get_feature_document`, `create_feature_document`, `update_feature_document`
- Milestones: `list_project_milestones`, `list_milestones`, `get_milestone`, `create_milestone`, `update_milestone`, `delete_milestone`, `reorder_milestones`, `set_task_milestone`
- Releases: `list_releases`, `get_release`, `list_release_milestones`, `create_release`, `update_release`, `delete_release`, `set_task_release`, `move_unfinished_release_items`
- Test cases: `list_test_cases`, `list_feature_test_cases`, `list_release_test_cases`, `get_test_case`, `create_test_case`, `update_test_case`, `delete_test_case`, `list_test_case_comments`, `create_test_case_comment`, `update_test_case_comment`, `delete_test_case_comment`
- Time entries: `list_task_time_entries`, `get_time_entry`, `create_time_entry`, `update_time_entry`
- Time off: `list_time_off`, `list_time_off_requests`, `list_pending_time_off_requests`, `get_time_off_request`, `request_time_off`, `update_time_off_request`, `cancel_time_off_request`, `approve_time_off_request`, `decline_time_off_request`, `get_time_off_balance`, `list_time_off_balances`, `set_time_off_allowance`
- Public holiday calendars: `list_holiday_countries`, `get_holiday_calendar`, `set_holiday_calendar`, `list_holiday_calendar_requests`, `approve_holiday_calendar_request`, `decline_holiday_calendar_request`, `cancel_holiday_calendar_request`, `set_holiday_calendar_deadline`
- Comments: `list_task_comments`, `create_task_comment`, `update_task_comment`, `delete_task_comment`
- Labels: `list_workspace_labels`, `create_label`, `attach_label_to_task`, `detach_label_from_task`, `delete_label`
- Task relations: `create_task_relation`, `get_task_relations`, `delete_task_relation`

Every tool carries MCP annotations: `readOnlyHint: true` on reads and `false`
on writes, and `destructiveHint: true` on the `delete_*` tools, so clients can
run reads freely and confirm the rest.

Call `list_project_columns` before setting a status: the column slugs it
returns are the values `create_task` and `update_task_status` accept.
Call `get_task_by_ticket_id` with a key such as `KAN-12` to retrieve one task
without listing a project. If the same key identifies multiple accessible tasks,
pass `workspaceId` or `projectId` to select one.
`list_workspace_members` resolves the user IDs the assignee tools expect.
Time entries have no delete endpoint on the API, so there is no
`delete_time_entry` tool.

`update_task`, `update_task_assignee` and `update_task_due_date` return 409
`TASK_ASSIGNEE_AWAY` when a start or due date they set falls on a day the
assignee is away: approved time off or a public holiday of their calendar. Only
the dates a call changes are checked, or both when the work goes to someone
else; pending requests never block, and planned work keeps its planned assignee
until the next Apply. Dates are read as days in the project's planning
timezone, or UTC when it has none, unless the call passes `timeZone` (an IANA
zone such as `Europe/Berlin`). The message names the dates, never the type of
time off.

`search` requires a `workspaceId` and searches that one workspace.
`list_task_activity` takes an optional `limit` (1 to 100) for the most recent
entries; without it, it returns the whole feed.

`create_task` accepts `customFields` (field ids from `list_custom_fields`, each
value a string). With `type: "feature"` it also accepts `featureComposition`:
milestones identified by your own `key`, existing Tasks/Bugs with no Feature
to move in, title-only Task/Bug drafts placed by `milestoneKey`, and
`unassignedReleaseId` for drafts without a milestone. The Feature and all of
it are saved together, or nothing is. `create_milestone` likewise accepts
`newTasks`, title-only Task/Bug drafts created in the new milestone and its
release.

### Documents and descriptions

`get_project_page` and `get_feature_document` return the body in slices with
`offset`, `totalLength`, `truncated` and `nextOffset`, plus the `revision`.
`get_task_description` returns 32,768-character pages with a `version`; pass it
back with `offset` to read on. `truncated` is false only when the result holds
the whole text.

`update_project_page` and `update_feature_document` rename, append Markdown
(`appendMarkdown`), or replace the whole `body`. A full replace needs the
`expectedRevision` you read and fails with `DOCUMENT_CONFLICT` if the document
changed since. Renames and appends use the current revision unless you pass
one.
`update_task_description` either appends Markdown or replaces the description,
and a replace needs `expectedDescription`, the complete current text. These
edits keep the attachments they remove. Document writes return the metadata
and `totalLength` instead of the body, and `update_task_description` returns
the task without its description, plus `descriptionLength`.

A Feature retains its task-resource identity with `type: "feature"`, and is a
knowledge record containing documentation, resources, milestones and implementation
history. Its status, priority, assignee, dates and release are null. Create one
with `create_task` and `type: "feature"`, omitting planning fields. Browse active or
archived Features with `list_features`; `archive_feature` changes only the
Feature's archive state. `set_task_feature` assigns Tasks/Bugs to a same-project
Feature or clears membership with null. `set_task_type` converts only Task ↔ Bug.
`update_task` can edit Feature knowledge fields without supplying planning values.

`type: "bug"` creates or classifies a Bug, with the same workflow, Feature and
release behavior as a Task. `create_task` accepts Task, Bug and Feature. `set_task_type` converts Task and Bug into each other; Features cannot be converted.
`list_tasks` accepts an exact `type` filter, so `type: "task"` excludes Bugs.
Reads retain the item's explicit type. Creating or converting Bugs requires a
server that supports them; ordinary `update_task` calls preserve the type.

A milestone belongs to one Feature and has a title, optional description, read-only start/end dates, Milestone Lead (`leadId`), read-only derived `status`, `priority`, nullable `releaseId`, manual ordering, and automatic `{total, started, completed}` progress. Status is Done when all nonarchived linked work is Done and at least one item exists, In Progress when any work is active or completed, and To Do otherwise. Activity follows the project workflow’s nonfinal-column order and Done flags. Mixed Done/To Do work is In Progress because completed work counts as started. Progress keeps its existing inclusion of archived work. `list_project_milestones` provides bounded paginated summaries including Feature titles. `list_milestones` takes `featureId`. `create_milestone` appends to that Feature and optionally accepts unique `taskIds` to atomically link existing Tasks/Bugs already in it, reassigning previous milestones. Invalid selections create nothing; `update_milestone` changes only provided fields, with null clearing optional fields. The `YYYY-MM-DD` dates are derived from nonarchived linked Tasks/Bugs, using one day for work with only one date and null for no dated work. They span releases and ignore display filters; progress still includes archived work. Milestone tools returning metadata accept optional `timeZone`, defaulting to UTC. Create/update tools do not accept status, column or date inputs. `reorder_milestones` takes the complete ordered `milestoneIds` array; duplicate and stale lists are rejected.

`create_task` accepts `milestoneId` with `featureId`, and `set_task_milestone` assigns a Task/Bug to a milestone of its existing Feature or clears it with null. Assignment never moves Feature membership. `list_tasks` accepts `featureId` and `milestoneId` filters before pagination, with `none` selecting unassigned items. Deleting a milestone keeps linked work in its Feature and Release. Milestone management uses the milestone permissions, lead assignment uses `task:assign`, and moving a Task/Bug into a milestone uses update permission for its type; progress reads use milestone read permission and include archived items independently of filters.

A release is a planned delivery in one project, with a start, a code freeze and
a submission date (`YYYY-MM-DD`, in that order) and progress counts. Its phase
isn't stored: compare today with the three dates. Every task carries a
`releaseId` (or `null`). `set_task_release` sets an explicit Task/Bug release.
New work inherits its milestone's release when omitted; explicit values, including
null, win. Assigning existing work inherits a milestone release only when currently
unassigned. Changing a milestone release moves linked work whose release matches
its prior release, preserving overrides. Clearing or deleting a milestone preserves
child releases. `list_tasks` filters by `releaseId`, or `none`.
`move_unfinished_release_items` moves the items that aren't done to another
release, or out of every release. Creating and updating releases needs
permission to update the project, and deleting one also needs permission to
edit tasks, bugs and milestones. Owners and admins have all of these by default.

A project with triage members sends new Tasks and Bugs from anyone else,
including issues created by repository integrations, to the virtual `triage`
status. `list_tasks` returns them in `data.triageTasks`, never in columns or
`plannedTasks`; pass `status: "triage"` to list only them. Work leaves Triage
only through `accept_triage_task`, which moves it to To Do (or the first open
column), or `decline_triage_task`, which archives it and posts the optional
`reason` as a comment. Both notify the reporter. `update_task_status`,
`update_task` and `move_task` refuse to set `triage` or to move work out of it.
Only triage members can accept or decline; with no triage members, holders of
`project:update` can still clear work that is waiting.

Time off is full days, start and end inclusive (`YYYY-MM-DD`), of type
`vacation`, `sick` or `public_holiday`. Every request starts pending,
including an approver's own, and overlapping the member's other pending or
approved days returns 409 `TIME_OFF_OVERLAP`. `list_time_off` shows who is away
and when; other members' entries carry only `id`, `userId`, `startDate` and
`endDate`, and type, note, status and balance stay visible to the person away
and to approvers. Approve and decline need the request's current `version`, so
call `get_time_off_request` first; an edit since then returns 409
`TIME_OFF_CHANGED`. Days are working days: Monday to Friday, minus the member's
calendar public holidays, counted per Jan-Dec year with no carry-over. Each type
has its own allowance, and balances report one per type. Going over an
allowance is allowed, so check `overAllowanceDays` on pending requests or
`remainingDays` in balances. `set_time_off_allowance` takes a `type`; it sets
that type's workspace default without `userId`, sets a member override with
`userId` and a number, and clears the override with `userId` and `days: null`.
Viewing the team needs `time_off:read`, requesting needs `time_off:create`, and
deciding, recording time off for others, reading other members' balances and
setting allowances need `time_off:approve`. Viewers get read by default,
members also create, and owners and admins also approve.

A member can pick a public holiday calendar: a country and optional region
from `list_holiday_countries`. `set_holiday_calendar` sets it, or clears it with
`country: null`; your own needs `time_off:create`, and another member's needs
`time_off:approve`. A member's first choice, "No calendar" included, applies at
once on or before the workspace's deadline (a UTC day that counts), or at any
time without one. Every later change by the member, and any choice after the
deadline, returns `status: "pending"` and waits for an approver: a new request
notifies approvers, who find it with `list_holiday_calendar_requests` and
decide it with `approve_holiday_calendar_request` or
`decline_holiday_calendar_request` and the `version` they reviewed, after which
the member is notified unless they decided it themselves. Sending another
change while one waits updates that request (its `version` goes up) without
notifying anyone. `cancel_holiday_calendar_request`, or sending the current
calendar again, withdraws a pending change. Approvers' changes, for themselves or another
member, apply at once, and `set_holiday_calendar_deadline` sets or clears the
deadline (`time_off:approve`). An applied calendar's holidays count as approved
time off without requests: they never count as days of a request, weekday ones
count as used `public_holiday` days, planned work skips them, and plans that
include the member become outdated. Only public holidays are used, so members
can still request `public_holiday` time off for other days, such as bank
holidays. `get_holiday_calendar` returns a member's calendar, its holidays for
a year, any pending change and the deadline. In `list_time_off`, `holidays`
lists every member's calendar days in the window; names appear only on your
own, or on everyone's for approvers, and other members never see a country or
region, nor does any notification. Pass `lang` for localized names.

`list_teams` lists a workspace's teams by name, each with its `members` and
linked `projects`. Any workspace member can read them, and linked projects you
can't access are left out. Members of a team can open its linked projects even
when their own project access is limited to selected projects. Teams are
created and changed in the web app or through the API's Teams routes; the MCP
server only reads them.

`list_project_links` lists the links in a project's Resources, each with its
`title`, `url` and `position`, in the order people arranged them. Anyone with
access to the project can read them. Links are added and changed on the
project's Overview or through the API's Project links routes; the MCP server
only reads them.

Relations (`blocks` and `related`) link Tasks and Bugs. Features do not have
relations, so `create_task_relation` refuses a Feature on either end. It still
accepts the deprecated `subtask` relation type, which puts the target into the
source's feature, and `get_task_relations` lists feature links as `subtask`
entries. Prefer `set_task_feature` and the task's `featureId`.

## Releasing

Bump `version` in `packages/mcp/package.json` and merge to `main`. The [publish workflow](../../.github/workflows/publish-mcp.yml) runs the package tests, publishes the new version to npm, and creates a `mcp-v<version>` GitHub release. Nothing is published while the version stays the same, so tool changes reach npm only once the version is bumped.

Publishing a GitHub release manually also works: tag it `mcp-v<version>` with the tag version matching `packages/mcp/package.json` on the tagged commit.

Tasks and Bugs accept `estimateSeconds` as total effort in whole minutes (for example, 5400 seconds for 1.5 hours). Start and due dates come from project Preview/Apply planning; `update_task_due_date` sets or clears a due date by hand, which takes planned work off its estimate until the next Apply. `update_task_estimate` accepts null to clear an estimate.
