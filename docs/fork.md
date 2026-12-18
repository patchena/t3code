# Fork features

This fork (`patchena/t3code`, branch `nightly`) tracks `pingdotgg/t3code` `main` and carries the following changes on top. Keep them when merging upstream.

## Worktree location inside the project

**Settings → Worktrees → Worktree location** offers three modes: **T3 home folder**, **Inside the project**, and **Custom folder** (absolute path).

- **Inside the project** takes a relative folder (default `.worktrees`, `./` prefix accepted) and anchors it at the main checkout of the project's repository, also for subfolder projects and projects opened from a linked worktree. New worktrees land in `<main checkout>/<folder>/<branch>-<hash>`.
- The folder is excluded through `.git/info/exclude`; `.gitignore` stays untouched. Creation is refused for `..`, `.git` names, symlinks, tracked files at the target, ignore rules that re-include the folder, and targets inside another worktree. Bare repositories are rejected.
- Missing in-project worktrees are recreated on turn start, terminal open, and checkpoint rollback only within their own project, also after the setting changed.
- Storage cleanup removes in-project worktrees only when they are registered with the project's repository.
- Thread moves between environments and pull request review checkouts follow the in-project folder. Task folders spanning several repositories need an absolute location.
- The web client accepts the mode only on servers that report the `repositoryWorktreesDirectory` capability.

Code: `packages/shared/src/worktreesDirectory.ts`, `apps/server/src/worktreesDirectory.ts`, `apps/server/src/vcs/managedWorktreePaths.ts`, `apps/server/src/vcs/worktreeList.ts`, `apps/web/src/components/settings/StorageSettings.tsx`.

## Auto-hide sidebar

On web and desktop, a hidden sidebar shows over the chat when the pointer reaches the left window edge and hides again when the pointer leaves it. It stays open while typing in it or while a menu or dialog opened from it is open; `Escape` hides it. The width is resizable in both states and persists.

Code: `apps/web/src/components/ui/sidebar.tsx`, `apps/web/src/components/AppSidebarLayout.tsx`, `apps/web/src/localApi.ts` (`isContextMenuOpen`). User docs: [thread-sidebar.md](user/thread-sidebar.md#hide-the-sidebar).

## Thread status frames

Sidebar thread rows with a status carry an inset frame in the status color, stronger on hover. Rows in the `outline` variant keep their own outline.

Code: `apps/web/src/components/sidebar/SidebarThreadRow.tsx` (`statusRing`).

## Telemetry disabled

Product analytics, OpenTelemetry export (server and desktop), and relay client tracing are turned off unconditionally.

Code: `apps/server/src/telemetry/AnalyticsService.ts` (`layer`), `apps/server/src/cli/config.ts` and `apps/desktop/src/app/DesktopObservability.ts` (`OtelEnvironment.disabled`), `packages/shared/src/relayTracing.ts` (`layer`).
