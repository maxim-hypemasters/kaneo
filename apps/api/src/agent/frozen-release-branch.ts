export type FreezeWindow = {
  name: string;
  codeFreezeDate: string;
  submissionDate: string;
};

/**
 * The branch the agent's work targets once the task's release is frozen:
 * today, a calendar day in the project's planning time zone, falls on or
 * after the code freeze date and no later than the submission date. The name
 * is used as it is, so a name that is no branch fails the run as a missing one.
 * YYYY-MM-DD strings sort as the days they name.
 */
export function frozenReleaseBranch(
  release: FreezeWindow | null,
  today: string,
): string | null {
  if (!release) return null;
  if (today < release.codeFreezeDate || today > release.submissionDate)
    return null;
  return `release/${release.name}`;
}
