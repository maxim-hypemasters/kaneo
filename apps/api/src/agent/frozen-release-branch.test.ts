import { describe, expect, it } from "vite-plus/test";
import { frozenReleaseBranch } from "./frozen-release-branch";

const release = {
  name: "2.4",
  codeFreezeDate: "2026-10-10",
  submissionDate: "2026-10-20",
};

describe("frozenReleaseBranch", () => {
  it("has no branch for a task without a release", () => {
    expect(frozenReleaseBranch(null, "2026-10-15")).toBeNull();
  });

  it("has no branch before the code freeze", () => {
    expect(frozenReleaseBranch(release, "2026-10-09")).toBeNull();
  });

  it("names the release branch from the freeze day through submission day", () => {
    for (const day of ["2026-10-10", "2026-10-15", "2026-10-20"])
      expect(frozenReleaseBranch(release, day)).toBe("release/2.4");
  });

  it("has no branch after the submission date", () => {
    expect(frozenReleaseBranch(release, "2026-10-21")).toBeNull();
  });

  it("uses the release name as it is", () => {
    expect(
      frozenReleaseBranch({ ...release, name: "Spring 2026" }, "2026-10-12"),
    ).toBe("release/Spring 2026");
  });
});
