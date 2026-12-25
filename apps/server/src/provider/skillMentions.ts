import type {
  ProviderAdapterSessionRuntime,
  ProviderAdapterTurnMessage,
} from "@t3tools/provider-core/server/ProviderAdapter";
import type { OrchestrationMessageContext } from "@t3tools/contracts/composerContext";
import { projectComposerContextForProvider } from "@t3tools/shared/composerContextReferences";
import {
  SKILL_MENTION_PATTERN,
  skillInstructionsNote,
  withoutSkillMentions,
} from "@t3tools/shared/composerInlineTokens";
import * as Effect from "effect/Effect";

interface PromptMessage {
  readonly text: string;
  readonly context?: OrchestrationMessageContext | undefined;
}

type SkillNames<E, R> = Effect.Effect<ReadonlySet<string> | undefined, E, R>;

const NO_SKILLS: ReadonlySet<string> = new Set();

export const sessionSkillNames = <E, R>(
  session: Pick<ProviderAdapterSessionRuntime, "skillNames">,
  cwd: Effect.Effect<string | null, E, R>,
): SkillNames<E, R> =>
  session.skillNames === undefined
    ? Effect.succeed(NO_SKILLS)
    : Effect.flatMap(cwd, session.skillNames);

export const quoteForProvider = Effect.fn("skillMentions.quoteForProvider")(function* <E, R>(
  render: (quote: (text: string) => string) => string,
  skillNames: SkillNames<E, R>,
) {
  let quotesSkill = false;
  const inert = render((quoted) => {
    const text = withoutSkillMentions(quoted);
    quotesSkill ||= text !== quoted;
    return text;
  });
  if (!quotesSkill) return inert;
  const names = yield* skillNames;
  return names === undefined ? inert : render((quoted) => withoutSkillMentions(quoted, names));
});

export const readMessageTextForProvider = <E, R>(
  message: PromptMessage,
  skillNames: SkillNames<E, R>,
) =>
  quoteForProvider((quote) => {
    const text = projectComposerContextForProvider({
      text: message.text,
      records: message.context?.records ?? [],
      quote,
    });
    return message.context?.guest === undefined ? text : withoutSkillMentions(text);
  }, skillNames);

export const invokesSkills = (
  message: Pick<ProviderAdapterTurnMessage, "createdBy" | "scheduledTaskId" | "text">,
): boolean =>
  message.createdBy === "user" &&
  message.scheduledTaskId === undefined &&
  message.text.search(SKILL_MENTION_PATTERN) !== -1;

export function annotateSkillMentions(
  text: string,
  skills: ReadonlyMap<string, { readonly path: string }>,
): string {
  const annotated = new Set<string>();
  return text.replace(SKILL_MENTION_PATTERN, (match, before: string, name: string) => {
    const skill = skills.get(name);
    if (skill === undefined) return match;
    if (annotated.has(name)) return `${before}${name}`;
    annotated.add(name);
    return `${before}${name} ${skillInstructionsNote(skill.path)}`;
  });
}
