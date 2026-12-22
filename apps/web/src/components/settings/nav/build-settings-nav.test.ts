import { describe, expect, it } from "vite-plus/test";
import { buildSettingsNav } from "@/components/settings/nav/build-settings-nav";

const t = (key: string) => key;

function build(
  overrides: Partial<Parameters<typeof buildSettingsNav>[0]> = {},
) {
  return buildSettingsNav({
    t,
    workspaceName: "Acme",
    billingEnabled: false,
    canImport: false,
    canManageSettings: false,
    hasAssistant: false,
    hasAiAgent: false,
    canManageTimeOff: false,
    hasAdminAccess: false,
    projects: [],
    ...overrides,
  });
}

describe("buildSettingsNav", () => {
  it("labels the workspace group with the workspace name", () => {
    expect(build().workspace.label).toBe("Acme");
    expect(build({ workspaceName: undefined }).workspace.label).toBe(
      "navigation:page.settingsWorkspaceTab",
    );
  });

  it("only offers billing when billing is enabled", () => {
    const linkIds = (nav: ReturnType<typeof build>) =>
      nav.workspace.links.map((link) => link.id);

    expect(linkIds(build())).not.toContain("workspace-billing");
    expect(linkIds(build({ billingEnabled: true }))).toContain(
      "workspace-billing",
    );
  });

  it("only offers import to people who can import", () => {
    const links = (nav: ReturnType<typeof build>) =>
      nav.workspace.links.map((link) => link.to);

    expect(links(build())).not.toContain(
      "/dashboard/settings/workspace/import",
    );
    expect(
      links(
        build({
          canImport: true,
          canManageTimeOff: true,
          billingEnabled: true,
        }),
      ),
    ).toEqual([
      "/dashboard/settings/workspace/general",
      "/dashboard/settings/workspace/roles",
      "/dashboard/settings/workspace/labels",
      "/dashboard/settings/workspace/time-off",
      "/dashboard/settings/workspace/import",
      "/dashboard/settings/workspace/billing",
    ]);
  });

  it("offers AI providers to all members when the assistant is enabled", () => {
    const links = (enabled: boolean) =>
      build({ hasAssistant: enabled }).account.links.map((link) => link.to);
    const path = "/dashboard/settings/account/ai-providers";
    expect(links(true)).toContain(path);
    expect(links(false)).not.toContain(path);
  });

  it("only offers the workspace provider to settings managers when the instance has it", () => {
    const linkIds = (nav: ReturnType<typeof build>) =>
      nav.workspace.links.map((link) => link.id);

    expect(linkIds(build())).not.toContain("workspace-assistant");
    expect(linkIds(build({ canManageSettings: true }))).not.toContain(
      "workspace-assistant",
    );
    expect(linkIds(build({ hasAssistant: true }))).not.toContain(
      "workspace-assistant",
    );

    const nav = build({
      canManageSettings: true,
      hasAssistant: true,
      canImport: true,
    });
    expect(nav.workspace.links.map((link) => link.to)).toEqual([
      "/dashboard/settings/workspace/general",
      "/dashboard/settings/workspace/roles",
      "/dashboard/settings/workspace/labels",
      "/dashboard/settings/workspace/assistant",
      "/dashboard/settings/workspace/import",
    ]);
    expect(
      nav.workspace.links.find((link) => link.id === "workspace-assistant")
        ?.label,
    ).toBe("settings:assistantPage.title");
  });

  it("only offers the AI agent's runner to settings managers when the instance has it", () => {
    const linkIds = (nav: ReturnType<typeof build>) =>
      nav.workspace.links.map((link) => link.id);

    expect(linkIds(build({ canManageSettings: true }))).not.toContain(
      "workspace-ai-agent",
    );
    expect(linkIds(build({ hasAiAgent: true }))).not.toContain(
      "workspace-ai-agent",
    );

    const nav = build({
      canManageSettings: true,
      hasAssistant: true,
      hasAiAgent: true,
    });
    expect(nav.workspace.links.map((link) => link.to)).toEqual([
      "/dashboard/settings/workspace/general",
      "/dashboard/settings/workspace/roles",
      "/dashboard/settings/workspace/labels",
      "/dashboard/settings/workspace/assistant",
      "/dashboard/settings/workspace/ai-agent",
    ]);
    expect(
      nav.workspace.links.find((link) => link.id === "workspace-ai-agent")
        ?.label,
    ).toBe("settings:aiAgentPage.title");
  });

  it("only offers time off settings to people who can approve time off", () => {
    const links = (nav: ReturnType<typeof build>) =>
      nav.workspace.links.map((link) => link.to);

    expect(links(build())).not.toContain(
      "/dashboard/settings/workspace/time-off",
    );
    expect(links(build({ canManageTimeOff: true }))).toEqual([
      "/dashboard/settings/workspace/general",
      "/dashboard/settings/workspace/roles",
      "/dashboard/settings/workspace/labels",
      "/dashboard/settings/workspace/time-off",
    ]);
  });

  it("only shows administration to instance admins", () => {
    expect(build().admin).toBeNull();
    expect(
      build({ hasAdminAccess: true }).admin?.links.map((link) => link.to),
    ).toEqual([
      "/dashboard/settings/admin/users",
      "/dashboard/settings/admin/workspaces",
      "/dashboard/settings/admin/authentication",
    ]);
  });

  it("gives every project its own settings pages", () => {
    const nav = build({
      projects: [{ id: "p1", name: "Kaneo Web", icon: "Unknown" }],
    });

    expect(nav.projects).toHaveLength(1);
    expect(nav.projects[0]?.links.map((link) => link.to)).toEqual([
      "/dashboard/settings/projects/p1/general",
      "/dashboard/settings/projects/p1/workflow",
      "/dashboard/settings/projects/p1/custom-fields",
      "/dashboard/settings/projects/p1/visibility",
      "/dashboard/settings/projects/p1/triage",
      "/dashboard/settings/projects/p1/integrations",
      "/dashboard/settings/projects/p1/calendar",
    ]);
    expect(nav.projects[0]?.links[2]?.label).toBe(
      "settings:projectCustomFields.title",
    );
    expect(nav.projects[0]?.icon).toBeDefined();
  });
});
