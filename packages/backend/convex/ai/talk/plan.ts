import type { FunctionReturnType } from "convex/server";
import type { internal } from "../../_generated/api";
import { type TalkClock, talkCue } from "../../talk/clock";
import { talkSystem } from "../../talk/memory";
import { raises } from "../../talk/safety";
import { safetySkill } from "../../talk/safetyScript";
import {
	COMPANION_FALLBACK_NAME,
	companionPrompt,
	type TalkStyle,
} from "../prompts/companion";
import type { TalkPeak } from "../safeguard";
import type { AnthropicTurn } from "./openaiCompat";

export type TurnMemory = NonNullable<
	FunctionReturnType<typeof internal.talk.remember.forTurn>
>;

export function planTurn(input: {
	memory: TurnMemory | null;
	phrase: TalkPeak | null;
	clock: TalkClock;
	agentSystem: string;
	turns: AnthropicTurn[];
}) {
	const { memory, phrase, clock, agentSystem, turns } = input;
	const peak =
		phrase && raises(memory?.safety, phrase) ? phrase : memory?.safety;
	// Elevated or crisis Talk names no tool (#1250), from the very turn that
	// raises it, before the raise is stored.
	const shown = memory && peak ? { ...memory, tools: undefined } : memory;
	const name = memory?.name ?? COMPANION_FALLBACK_NAME;
	const cue = talkCue(clock, peak?.level === "crisis");
	const systemAs = (
		n: string,
		person = memory?.person,
		style: TalkStyle | undefined = memory?.style
	) =>
		talkSystem(
			[companionPrompt(n, person, style), agentSystem]
				.filter(Boolean)
				.join("\n\n"),
			shown,
			turns,
			cue,
			safetySkill(peak)
		);
	return {
		crisisLine: peak?.level === "crisis" && !memory?.crisisLineSpoken,
		cue,
		name,
		peak,
		systemAs,
	};
}
