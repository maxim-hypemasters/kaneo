import { describe, expect, it } from "vite-plus/test";
import { assetPermissions } from "./asset-permissions";

describe("assetPermissions", () => {
  it.each(["task", "bug", "feature"])(
    "needs %s:read for a file on that type of work",
    (taskType) => {
      for (const surface of ["description", "comment"]) {
        expect(assetPermissions({ surface, taskType })).toEqual([
          { [taskType]: ["read"] },
        ]);
      }
    },
  );

  it("follows the page or test case a file belongs to", () => {
    expect(
      assetPermissions({ surface: "description", documentId: "page" }),
    ).toEqual([{ document: ["read"] }]);
    expect(
      assetPermissions({ surface: "description", testCaseId: "case" }),
    ).toEqual([{ test_case: ["read"] }]);
  });

  it("treats a project description as part of the project", () => {
    expect(assetPermissions({ surface: "project-description" })).toEqual([
      { project: ["read"] },
    ]);
  });

  it("falls back to task:read when nothing claims the file", () => {
    expect(
      assetPermissions({ surface: "description", taskType: null }),
    ).toEqual([{ task: ["read"] }]);
  });

  it("opens a staged file to whoever could be filling in a form", () => {
    const staged = assetPermissions({ surface: "draft" });
    expect(staged).toContainEqual({ bug: ["create"] });
    expect(staged).toContainEqual({ document: ["update"] });
    expect(staged).toContainEqual({ project: ["edit_details"] });
    expect(staged).not.toContainEqual({ task: ["read"] });
  });
});
