import * as HostProcess from "@t3tools/shared/HostProcess";
import {
  isGitDirectoryName,
  parseRelativeWorktreesDirectory,
} from "@t3tools/shared/worktreesDirectory";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import { makeRealLocation } from "../realLocation.ts";
import * as ServerSettings from "../serverSettings.ts";
import { isFilesystemRoot, managedWorktreesDirectories } from "../worktreesDirectory.ts";
import * as GitVcsDriver from "./GitVcsDriver.ts";

interface WorktreeLocationSettings {
  readonly worktreesDirectory: string;
  readonly previousWorktreesDirectories: ReadonlyArray<string>;
}

export const makeManagedWorktreePaths = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const serverConfig = yield* ServerConfig.ServerConfig;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const windows = yield* HostProcess.isWindows;
  const pathKey = (target: string) => (windows ? target.toLowerCase() : target);

  const realLocation = makeRealLocation(fileSystem, path);

  const isNormalizedAbsolute = (target: string) =>
    path.isAbsolute(target) && path.resolve(target) === target;

  const isProjectWorktreePath = Effect.fn("ManagedWorktreePaths.isProjectWorktreePath")(
    function* (input: {
      readonly worktreePath: string;
      readonly projectRoot: string;
      readonly settings: WorktreeLocationSettings;
    }) {
      if (!isNormalizedAbsolute(input.worktreePath)) return false;
      const storages = [
        input.settings.worktreesDirectory,
        ...input.settings.previousWorktreesDirectories,
      ].flatMap((setting) => {
        const segments = parseRelativeWorktreesDirectory(setting);
        return segments === null ? [] : [segments];
      });
      if (storages.length === 0) return false;
      const main = yield* git.readMainCheckout(input.projectRoot);
      if (main === null) return false;
      const candidate = yield* realLocation(input.worktreePath);
      return (
        !isGitDirectoryName(path.basename(candidate)) &&
        storages.some(
          (storage) =>
            pathKey(path.dirname(candidate)) === pathKey(path.join(main.real, ...storage)),
        )
      );
    },
  );

  const isManagedWorktreePath = Effect.fn("ManagedWorktreePaths.isManagedWorktreePath")(
    function* (input: { readonly worktreePath: string; readonly projectRoot: string }) {
      if (!isNormalizedAbsolute(input.worktreePath)) return false;
      const settings = yield* serverSettings.getSettings.pipe(
        Effect.orElseSucceed(() => ({ worktreesDirectory: "", previousWorktreesDirectories: [] })),
      );
      const roots = yield* Effect.forEach(
        managedWorktreesDirectories(
          settings,
          serverConfig.worktreesDir,
          path,
          yield* HostProcess.HomeDirectory,
        ),
        realLocation,
      );
      const candidate = yield* realLocation(input.worktreePath);
      const inAbsoluteRoot = roots.some((root) => {
        if (isFilesystemRoot(root, path)) return false;
        const relative = path.relative(root, candidate);
        const segments = relative.split(path.sep);
        return (
          !path.isAbsolute(relative) &&
          segments.length === 2 &&
          segments.every((segment) => segment !== "" && segment !== "..")
        );
      });
      return inAbsoluteRoot || (yield* isProjectWorktreePath({ ...input, settings }));
    },
  );

  return { isManagedWorktreePath, isProjectWorktreePath };
});
