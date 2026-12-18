const UNPORTABLE_CHARACTERS = /[\p{Cc}<>:"|?*]/u;
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

export function isGitDirectoryName(segment: string): boolean {
  return /^(\.git|git~\d+)[. ]*$/i.test(segment);
}

export function parseRelativeWorktreesDirectory(setting: string): ReadonlyArray<string> | null {
  if (
    setting === "" ||
    setting.startsWith("~") ||
    /^[\\/]/.test(setting) ||
    UNPORTABLE_CHARACTERS.test(setting)
  ) {
    return null;
  }
  const segments = setting.split(/[\\/]+/).filter((segment) => segment !== "" && segment !== ".");
  const safe = segments.every(
    (segment) =>
      !/[. ]$/.test(segment) && !isGitDirectoryName(segment) && !WINDOWS_DEVICE_NAME.test(segment),
  );
  return segments.length > 0 && safe ? segments : null;
}
