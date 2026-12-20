import type { AnthropicTurn } from "../ai/talk/openaiCompat";
import type { TalkLine } from "./transcript";

const TALK_KEY_PARTS = /^(\d+)\.(?:(\d+)\.)?/;

export const TALK_CEILING_MS = 15 * 60 * 1000;
export const REOPEN_CEILING_MS = 5 * 60 * 1000;
const WRAP_UP_MS = 5 * 60 * 1000;
const ENDING_SOON_MS = 2 * 60 * 1000;

const LAST_MINUTE_MS = 60 * 1000;

const share = (ms: number, ceilingMs: number) =>
	(ms * Math.min(ceilingMs, TALK_CEILING_MS)) / TALK_CEILING_MS;
export const wrapUpMs = (ceilingMs: number) =>
	Math.max(
		share(WRAP_UP_MS, ceilingMs),
		Math.min(LAST_MINUTE_MS, ceilingMs / 2)
	);

const endingSoonMs = (ceilingMs: number) =>
	Math.max(
		share(ENDING_SOON_MS, ceilingMs),
		Math.min(LAST_MINUTE_MS, ceilingMs / 4)
	);

/**
 * `silentTurns`: companion lines since the person last spoke or typed, when
 * this turn is a re-engage on the agent's `turn_timeout`; null when it
 * answers them. Counted, not timed: a reply is done before its audio plays,
 * so time since it would count the companion's own speech as silence.
 */
export interface TalkClock {
	ceilingMs: number;
	elapsedMs: number;
	silentTurns: number | null;
}

export const mintTalkKey = (
	startedAt: number,
	ceilingS: number,
	secret: string,
	reopened = false
) => `${startedAt}.${ceilingS}.${reopened ? "r" : ""}${secret}`;

export function talkClockOf(
	talkKey: string,
	lines: TalkLine[],
	now: number
): TalkClock | null {
	const [, start, ceiling] = TALK_KEY_PARTS.exec(talkKey) ?? [];
	const startedAt = Number(start);
	if (!Number.isSafeInteger(startedAt)) {
		return null;
	}
	const lastPerson = lines.map((l) => l.role).lastIndexOf("person");
	const silentTurns =
		lines.at(-1)?.role === "companion" ? lines.length - 1 - lastPerson : null;
	const ceilingMs = ceiling ? Number(ceiling) * 1000 : TALK_CEILING_MS;
	return { ceilingMs, elapsedMs: now - startedAt, silentTurns };
}

export interface TalkCue {
	closing: boolean;
	note: string;
	/** Ends the turns on the person's side on a silence turn (Anthropic needs the last turn to be theirs). */
	stageDirection: string | null;
}

const NEVER_SAY_TIME =
	"Never say the time, minutes, seconds or any clock number aloud, and never mention this note.";
const SILENCE = "(They stay silent.)";
const MIRROR = "what they shared goes to their mirror";
const HELP =
	"the help on their screen stays, with people they can call right now";

export function talkCue(
	{ elapsedMs, ceilingMs, silentTurns }: TalkClock,
	crisis = false
): TalkCue {
	const left = ceilingMs - elapsedMs;
	const minutes = Math.max(0, Math.ceil(left / 60_000));
	const clock = `Talk clock: about ${minutes} min left of this talk. ${NEVER_SAY_TIME}`;
	const where = crisis ? HELP : MIRROR;

	if (silentTurns !== null) {
		if (silentTurns >= 2 || left <= 0) {
			return {
				closing: true,
				note: `${clock}\nThey have been silent a long while. Say a short, warm goodbye in one or two sentences: the talk is ending and ${where}. Ask nothing.`,
				stageDirection: SILENCE,
			};
		}
		return {
			closing: false,
			note: `${clock}\nThey have gone quiet. Check in gently in one short sentence; no pressure to talk, and they can type instead.`,
			stageDirection: SILENCE,
		};
	}

	if (left <= 0) {
		return {
			closing: true,
			note: `${clock}\nThe talk is at its end. Reply with one short, warm closing line: thank them, and say ${where}. Open nothing new and ask nothing.`,
			stageDirection: null,
		};
	}
	if (left <= endingSoonMs(ceilingMs)) {
		return {
			closing: false,
			note: `${clock}\nThe talk ends soon. If you haven't already, say plainly and in your own words that the talk will end soon, and ${crisis ? "ask who they can reach once it ends" : "ask if anything else belongs in their mirror"}. Open no new threads.`,
			stageDirection: null,
		};
	}
	if (left <= wrapUpMs(ceilingMs)) {
		return {
			closing: false,
			note: `${clock}\nThe talk is nearing its end. Open no new threads; ${crisis ? "keep to their safety right now and who they can reach" : "start drawing together what you have heard"}.`,
			stageDirection: null,
		};
	}
	return { closing: false, note: clock, stageDirection: null };
}

export function withCue(
	system: string,
	turns: AnthropicTurn[],
	cue: TalkCue | null
): string {
	if (!cue) {
		return system;
	}
	if (cue.stageDirection) {
		// A re-engage may already end on a noise-only person line ("...").
		const last = turns.at(-1);
		if (last?.role === "user" && typeof last.content === "string") {
			last.content += `\n\n${cue.stageDirection}`;
		} else {
			turns.push({ content: cue.stageDirection, role: "user" });
		}
	}
	return [system, cue.note].filter(Boolean).join("\n\n");
}
