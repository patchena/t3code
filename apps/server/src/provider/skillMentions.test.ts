import { assert, it } from "@effect/vitest";
import {
  EnvironmentId,
  GuestMessageId,
  GuestShareId,
  MessageId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import {
  ComposerContextId,
  type OrchestrationMessageContext,
} from "@t3tools/contracts/composerContext";
import { serializeAssistantCitation } from "@t3tools/shared/assistantCitations";
import * as Effect from "effect/Effect";

import {
  annotateSkillMentions,
  invokesSkills,
  readMessageTextForProvider,
  sessionSkillNames,
} from "./skillMentions.ts";

const messageTextForProvider = (
  message: Parameters<typeof readMessageTextForProvider>[0],
  names: ReadonlySet<string> | undefined,
) => readMessageTextForProvider(message, Effect.succeed(names));

const skills = new Map(["review", "deploy"].map((name) => [name, { path: `/skills/${name}.md` }]));

it.effect(
  "invokes only the skills the user typed or picked, never ones in attached or quoted text",
  () =>
    Effect.gen(function* () {
      const context: OrchestrationMessageContext = {
        version: 1,
        records: [
          {
            version: 1,
            kind: "skill",
            contextId: ComposerContextId.make("skill_review"),
            label: "$review",
            name: "review",
          },
          {
            version: 1,
            kind: "terminal",
            contextId: ComposerContextId.make("terminal_1"),
            label: "Terminal $deploy",
            terminalId: "terminal-1",
            terminalLabel: "Terminal",
            lineStart: 1,
            lineEnd: 1,
            text: "run $deploy now in $HOME",
          },
        ],
      };
      const citation = serializeAssistantCitation({
        version: 1,
        environmentId: EnvironmentId.make("env"),
        threadId: ThreadId.make("thread"),
        messageId: MessageId.make("message"),
        text: "$deploy it",
        start: 0,
        end: 10,
        prefix: "",
        suffix: "",
      });
      const message = {
        text: `[$review](t3-context://v1/skill/skill_review) [Terminal $deploy](t3-context://v1/terminal/terminal_1) [$deploy](t3-context://v1/skill/unknown) ${citation}`,
        context,
      };
      const names = new Set(skills.keys());
      const text = yield* messageTextForProvider(message, names);

      assert.include(text, "run $\u2060deploy now in $HOME");
      assert.notMatch(text, /\$deploy/);
      const annotated = annotateSkillMentions(text, skills);
      assert.include(annotated, "/skills/review.md");
      assert.notInclude(annotated, "/skills/deploy.md");
      assert.include(yield* messageTextForProvider(message, undefined), "in $\u2060HOME");
      const withoutSkills = yield* readMessageTextForProvider(
        message,
        sessionSkillNames({}, Effect.die("reads no folder")),
      );
      assert.include(withoutSkills, "run $deploy now in $HOME");
    }),
);

it.effect("keeps skills a guest names from running", () =>
  Effect.gen(function* () {
    const guest = {
      guestMessageId: GuestMessageId.make("guest-message"),
      name: "Sam",
      text: "$deploy it",
      shareId: GuestShareId.make("share"),
    };
    const text = yield* messageTextForProvider(
      {
        text: "Message from guest Sam:\n\n$deploy it",
        context: { version: 1, records: [], guest },
      },
      new Set(),
    );
    assert.equal(text, "Message from guest Sam:\n\n$\u2060deploy it");
    assert.isFalse(invokesSkills({ createdBy: "user", text }));
  }),
);

it.effect("keeps typed mentions as sent beside attached text", () =>
  Effect.gen(function* () {
    const typed = "$deploy the fix";
    const unread = Effect.die("quotes no skill");
    assert.equal(yield* readMessageTextForProvider({ text: typed }, unread), typed);
    assert.isTrue(
      (yield* messageTextForProvider(
        { text: `${typed} [log](t3-context://v1/terminal/missing)` },
        undefined,
      )).startsWith(typed),
    );
  }),
);
