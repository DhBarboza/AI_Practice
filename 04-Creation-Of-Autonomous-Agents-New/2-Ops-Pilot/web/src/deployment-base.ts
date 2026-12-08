export function resolveDeploymentBase(
  githubRepository: string | undefined,
): string {
  if (!githubRepository) {
    return "/opspilot/";
  }

  const segments = githubRepository.split("/");
  if (segments.length !== 2 || segments.some((segment) => segment.length === 0)) {
    throw new Error(
      "GITHUB_REPOSITORY must use the owner/repository format.",
    );
  }

  return `/${segments[1]}/opspilot/`;
}
