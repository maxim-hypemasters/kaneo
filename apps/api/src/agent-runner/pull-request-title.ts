/** "Pull request #12" for a GitHub pull request URL. */
export function pullRequestTitle(prUrl: string) {
  const number = prUrl.match(/\/pull\/(\d+)/)?.[1];
  return number ? `Pull request #${number}` : "Pull request";
}
