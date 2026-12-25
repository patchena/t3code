import { type RunId, ScheduledTaskId } from "@t3tools/contracts/baseSchemas";
import {
  changesThreadGoal,
  isGoalChange,
  type OrchestrationV2AppThread,
  type OrchestrationV2GoalCommand,
  type OrchestrationV2ProviderThread,
  type OrchestrationV2Run,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2TurnItem,
  runIsMaintenance,
  startsGoal,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { exceededDispatchModeLimit, turnStartedModes } from "@t3tools/contracts/providerPolicy";

type UserMessageItem = Extract<OrchestrationV2TurnItem, { type: "user_message" }>;
type Prompt = Pick<
  UserMessageItem,
  "type" | "inputIntent" | "runId" | "ordinal" | "messageId" | "scheduledTaskId"
>;
type TurnItems = ReadonlyArray<
  Prompt | { readonly type: Exclude<OrchestrationV2TurnItem["type"], "user_message"> }
>;
type PromptIndex = { byRun: Map<string, Prompt>; byMessage: Map<string, Prompt> };

type StartState = Pick<OrchestrationV2Run, "status" | "startedAt" | "restartContinuationOfRunId">;
type PromptedRun = Pick<OrchestrationV2Run, "id" | "userMessageId">;
type ConversationRun = StartState &
  PromptedRun &
  Pick<OrchestrationV2Run, "ordinal" | "freshContext">;

interface ConversationRuns {
  readonly runs: ReadonlyArray<ConversationRun>;
  readonly turnItems: TurnItems;
}

type ConversationThread = Pick<
  OrchestrationV2ProviderThread,
  "id" | "appThreadId" | "ownerNodeId" | "firstRunOrdinal" | "lastRunOrdinal"
>;

type GoalProjection = Pick<
  OrchestrationV2ThreadProjection,
  "runs" | "attempts" | "messages" | "providerThreads" | "providerTurns"
> & {
  readonly thread: Pick<
    OrchestrationV2AppThread,
    "id" | "activeProviderThreadId" | "runtimeMode" | "interactionMode"
  >;
  readonly turnItems: TurnItems;
};

const SCHEDULED_MESSAGE_ID =
  /^scheduled-task-message:(\S+?):(?:\d+:(?:scheduled|manual)$|webhook:)/u;

const promptIndexes = new WeakMap<TurnItems, PromptIndex>();
export function neverStarted(
  run: Pick<OrchestrationV2Run, "startedAt" | "restartContinuationOfRunId">,
): boolean {
  return run.startedAt === null && run.restartContinuationOfRunId === undefined;
}
export function cancelledBeforeStart(run: StartState): boolean {
  return run.status === "cancelled" && neverStarted(run);
}
export function scheduledRunTaskId(
  run: PromptedRun,
  turnItems: TurnItems,
): ScheduledTaskId | undefined {
  let index = promptIndexes.get(turnItems);
  if (index === undefined) {
    index = { byRun: new Map(), byMessage: new Map() };
    for (const item of turnItems) {
      if (item.type !== "user_message") continue;
      if (item.inputIntent !== "turn_start" && item.inputIntent !== "queued_turn") continue;
      if (item.runId !== null) {
        const first = index.byRun.get(item.runId);
        if (first === undefined || item.ordinal < first.ordinal) index.byRun.set(item.runId, item);
      }
      if (!index.byMessage.has(item.messageId)) index.byMessage.set(item.messageId, item);
    }
    promptIndexes.set(turnItems, index);
  }
  const prompt = index.byRun.get(run.id) ?? index.byMessage.get(run.userMessageId);
  if (prompt !== undefined) return prompt.scheduledTaskId;
  const taskId = SCHEDULED_MESSAGE_ID.exec(run.userMessageId)?.[1];
  return taskId === undefined ? undefined : ScheduledTaskId.make(taskId);
}
export function isScheduledFreshRun(
  run: PromptedRun & Pick<OrchestrationV2Run, "freshContext">,
  turnItems: TurnItems,
): boolean {
  return run.freshContext === true && scheduledRunTaskId(run, turnItems) !== undefined;
}
export function contextBoundaryOrdinal({ runs, turnItems }: ConversationRuns): number {
  let boundary = 0;
  for (const run of runs) {
    if (
      run.freshContext === true &&
      run.status !== "queued" &&
      run.status !== "rolled_back" &&
      !cancelledBeforeStart(run) &&
      run.ordinal > boundary &&
      !isScheduledFreshRun(run, turnItems)
    ) {
      boundary = run.ordinal;
    }
  }
  return boundary;
}
export function providerThreadPredatesBoundary(
  providerThread: Pick<OrchestrationV2ProviderThread, "firstRunOrdinal">,
  boundary: number,
): boolean {
  return (
    boundary > 0 &&
    (providerThread.firstRunOrdinal === null || providerThread.firstRunOrdinal < boundary)
  );
}
export function startedByScheduledFreshRun(
  { runs, turnItems }: ConversationRuns,
  providerThread: Pick<OrchestrationV2ProviderThread, "firstRunOrdinal" | "lastRunOrdinal">,
): boolean {
  return runs.some(
    (run) =>
      run.ordinal === providerThread.firstRunOrdinal &&
      (isScheduledFreshRun(run, turnItems) ||
        (run.ordinal === 1 &&
          providerThread.lastRunOrdinal === run.ordinal &&
          runs.some(
            (other) =>
              other.status !== "queued" &&
              !cancelledBeforeStart(other) &&
              isScheduledFreshRun(other, turnItems) &&
              scheduledRunTaskId(other, turnItems) === scheduledRunTaskId(run, turnItems),
          ))),
  );
}
export function conversationProviderThread<ProviderThread extends ConversationThread>(
  projection: ConversationRuns & {
    readonly thread: Pick<OrchestrationV2AppThread, "id" | "activeProviderThreadId">;
    readonly providerThreads: ReadonlyArray<ProviderThread>;
  },
): ProviderThread | undefined {
  const { thread, providerThreads } = projection;
  const active = providerThreads.find(({ id }) => id === thread.activeProviderThreadId);
  if (active === undefined) return undefined;
  const boundary = contextBoundaryOrdinal(projection);
  const holdsConversation = (candidate: ProviderThread) =>
    !providerThreadPredatesBoundary(candidate, boundary) &&
    !startedByScheduledFreshRun(projection, candidate);
  if (holdsConversation(active)) return active;
  let latest: ProviderThread | undefined;
  for (const candidate of providerThreads) {
    if (
      candidate.appThreadId === thread.id &&
      candidate.ownerNodeId === null &&
      candidate.lastRunOrdinal !== null &&
      candidate.lastRunOrdinal > (latest?.lastRunOrdinal ?? -1) &&
      holdsConversation(candidate)
    ) {
      latest = candidate;
    }
  }
  return latest ?? active;
}
function goalChangeWaits(
  { runs, messages }: Pick<GoalProjection, "runs" | "messages">,
  targetRunId: RunId,
  exceptRunId: RunId | undefined,
): boolean {
  return runs.some(
    (run) =>
      run.status === "queued" &&
      run.id !== exceptRunId &&
      run.steerWhenReadyRunId !== targetRunId &&
      changesThreadGoal(messages, run),
  );
}
export function goalCommandFitsRun(
  projection: GoalProjection,
  {
    command,
    commandRunId,
    providerInstanceId,
    run,
  }: {
    readonly command: OrchestrationV2GoalCommand;
    readonly commandRunId?: RunId | undefined;
    readonly providerInstanceId: ProviderInstanceId;
    readonly run: OrchestrationV2Run;
  },
): boolean {
  return (
    (run.status === "preparing" || run.status === "starting" || run.status === "running") &&
    run.providerInstanceId === providerInstanceId &&
    run.providerThreadId === conversationProviderThread(projection)?.id &&
    !runIsMaintenance(run, projection) &&
    !(isGoalChange(command) && goalChangeWaits(projection, run.id, commandRunId)) &&
    !(
      startsGoal(command) &&
      run.status === "running" &&
      exceededDispatchModeLimit(projection.thread, turnStartedModes(projection.attempts, run)) !==
        undefined
    )
  );
}
