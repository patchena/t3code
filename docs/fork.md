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

## Goal commands and skills during a turn

- `/goal <text>`, `clear`, `pause`, and `resume` sent while a turn runs change only the goal. The turn, its subagents, and its background tasks keep running.
- Codex applies them to the running turn when the command targets the same provider instance and conversation session and no older goal change waits. A new goal or `resume` also requires that the thread's permissions were not narrowed since the turn started.
- Otherwise they wait at the head of the queue, behind goal changes sent earlier, so the last one sent wins. A goal change queued explicitly keeps its place in the queue.
- A goal change at the head of the queue, or any waiting user message, ends the goal round at its next natural stop: the Stop hook on Claude, a goal pause on Codex and OpenCode. The goal continues after a user message. Held messages, `/compact`, `/logout`, and a bare `/goal` do not end the round.
- When setting a new goal fails, Codex and OpenCode resume the previous goal if T3 Code had paused it for queued work; Codex also restores a goal it had already replaced.
- Goal commands from scheduled tasks change the goal of a running turn only when a user sends them now, and do not end a goal round.
- On Claude and Codex, skills mentioned in a goal or in a message steered into a running turn carry the path of their `SKILL.md`, only for messages the user wrote. OpenCode receives them as native skill references.
- Skill mentions in attached context, quotes, guest text, attachment names, pull request watch fields, and question text or option labels written by an agent are neutralized before they reach the provider: link-style mentions on every provider, `$name` mentions only on providers whose session reports its skill names (Codex, Claude, OpenCode).
- On web, desktop, and mobile, the goal's **Resume** and **Clear** stay usable while the agent works. A queued command that cannot join the turn shows **Move to front** instead of **Send now**.

Code: `apps/server/src/orchestration-v2/Orchestrator.ts` (`goalAppliesDuringRun`), `apps/server/src/orchestration-v2/QueuedRunOrder.ts`, `apps/server/src/orchestration-v2/Adapters/CodexAdapter.ts`, `apps/server/src/orchestration-v2/Adapters/ClaudeAdapter.ts`, `packages/provider-opencode/src/server/v2/adapter.ts`, `packages/provider-core/src/server/mcpSession.ts` (`goalPauseReason`), `packages/shared/src/conversationProviderThread.ts` (`goalCommandFitsRun`), `packages/shared/src/composerInlineTokens.ts` (`withoutSkillMentions`), `apps/server/src/provider/skillMentions.ts`, `packages/client-runtime/src/state/threadWorkflows.ts`. User docs: [composer.md](user/composer.md#goals).

## T3 Connect recovery after an offline phase

- A cloudflared bootstrap request answered with HTTP 401 counts as a tunnel rejection. Bootstrap timeouts and other HTTP statuses do not. Four rejections request a recovery.
- A rejection ends the retry wait of a running recovery when the previous attempt failed in transport. The wait after an early retry always runs in full.
- After a relay answer or a relay timeout, `Retry-After` and backoff apply in full.

Code: `apps/server/src/cloud/ManagedEndpointRuntime.ts` (`isRejectedRelayClientTunnelOutput`, `offerRecovery`), `apps/server/src/cloud/managedTunnelStartup.ts` (`managedTunnelRecoveryRetrySchedule`), `apps/server/src/cloud/relayResponse.ts` (`isRelayTransportFailure`).

## Telemetry disabled

Product analytics, OpenTelemetry export (server and desktop), and relay client tracing are turned off unconditionally.

Code: `apps/server/src/telemetry/AnalyticsService.ts` (`layer`), `apps/server/src/cli/config.ts` and `apps/desktop/src/app/DesktopObservability.ts` (`OtelEnvironment.disabled`), `packages/shared/src/relayTracing.ts` (`layer`).
