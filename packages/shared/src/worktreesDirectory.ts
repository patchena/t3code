// Characters Windows forbids in names, so a setting synced between hosts means the same folders.
const UNPORTABLE_CHARACTERS = /[\p{Cc}<>:"|?*]/u;
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

/** True for names Git or Windows treat as the repository directory, including the NTFS short name. */
export function isGitDirectoryName(segment: string): boolean {
  return /^(\.git|git~\d+)[. ]*$/i.test(segment);
}

/**
 * Folders below each repository's main checkout, or null when the setting is empty, absolute,
 * home-relative, or unsafe. Both separators split, so foreign-platform roots never pass as relative.
 */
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
      // Windows drops trailing dots and spaces, which also covers "." and "..".
      !/[. ]$/.test(segment) && !isGitDirectoryName(segment) && !WINDOWS_DEVICE_NAME.test(segment),
  );
  return segments.length > 0 && safe ? segments : null;
}
