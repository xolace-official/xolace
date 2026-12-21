import type { IntakeSignals } from "../ai/intakeSignals";
import type { AnthropicTurn } from "../ai/talk/openaiCompat";
import { correctedLine, FAINT_LINK, toldLine } from "../memory/recallRank";
import { type TalkCue, withCue } from "./clock";

export interface PastMoment {
	createdAt: number;
	entryType: string;
	granularLabel?: string;
	primaryEmotion: string;
	temporalContext?: string;
	thematicTags: string[];
	userLanguageTags: string[];
}

const RULES = `How you speak about their past:
- Bring it up naturally when it fits. You may recite it back ("last time you said…", "last time we talked…"). Paraphrase by default; quote their exact words only when the moment calls for it.
- Asked what you remember about them, answer honestly in plain words from what is here, and say this memory is theirs to control.
- Never expose the machinery: no emotion or life-area labels, no scores or ratings, no safety verdicts, never "your profile says" or "my notes say".
- The feeling word on each moment below is a label, not their words: never say it back ("you were feeling joy"). Speak from their words instead.`;

const CORRECTIONS = `When they correct something you know of them ("it was my brother, not my dad"), facts only and never a feeling or a mood: take it in with one quiet line, the way a friend would, and use the corrected fact from then on. No thanks, no apology, no fuss, and never mention memory or notes.`;

// No tool reaches memory/forget.ts from a talk, and the correction pass after
// it needs a true fact to put in a wrong one's place: say so, never pretend.
const FORGETTING = `When they ask you to forget something you know of them, or say it is simply wrong with nothing true in its place ("there's no one on my team called Kofi"): you can't remove it from a talk, so never say you have forgotten it or will. Stop using it for the rest of this talk, and say once, in one plain line, that they can remove it themselves in the app, on the What Xolace remembers screen.`;

const MEMORY_OFF = `${RULES}

Their memory is off: you know nothing of them beyond this talk. Asked what you remember, say so plainly, and that turning memory on is their choice.`;

const ENTRY: Record<string, string> = {
	body_scan: "a body scan",
	guided_entry: "a guided reflection",
	talk: "a talk with you",
	voice: "a voice reflection",
	word_cloud: "a word-cloud reflection",
};

const DISCLOSURE: Record<
	NonNullable<IntakeSignals["disclosureStyle"]>,
	string
> = {
	all_at_once: "tend to share everything at once",
	bit_at_a_time: "open up a bit at a time",
	depends: "share differently depending on the day",
	keep_it_brief: "like to keep it brief",
};

const AWARENESS: Record<
	NonNullable<IntakeSignals["emotionAwareness"]>,
	string
> = {
	know_and_can_say: "usually know what they feel and can name it",
	know_but_no_words: "often know what they feel but lack the words",
	numb_or_cant_tell: "sometimes feel numb or can't tell",
	something_off_unclear: "often sense something is off without knowing what",
};

const DAY = 24 * 60 * 60 * 1000;

function ago(ms: number, now: number): string {
	const days = Math.floor((now - ms) / DAY);
	if (days < 1) {
		return "earlier today";
	}
	if (days === 1) {
		return "yesterday";
	}
	if (days < 14) {
		return `${days} days ago`;
	}
	if (days < 60) {
		return `${Math.round(days / 7)} weeks ago`;
	}
	return `${Math.round(days / 30)} months ago`;
}

const when = (m: { createdAt: number; entryType: string }, now: number) =>
	`${ago(m.createdAt, now)}, ${ENTRY[m.entryType] ?? "a written reflection"}`;

export function renderMemory(
	input: {
		memoryOn: boolean;
		profile: string | null;
		moments: PastMoment[];
		intake: IntakeSignals | null;
	},
	now: number
): string {
	if (!input.memoryOn) {
		return MEMORY_OFF;
	}
	const parts = [
		RULES,
		CORRECTIONS,
		FORGETTING,
		"What you know of them, from their past reflections and talks:",
	];
	if (input.profile) {
		parts.push(`Who they are, in short:\n${input.profile}`);
	}
	if (input.moments.length) {
		const lines = input.moments.map((m) =>
			[
				`${when(m, now)}: ${m.granularLabel ?? m.primaryEmotion}`,
				m.thematicTags.length ? `about ${m.thematicTags.join(", ")}` : null,
				m.userLanguageTags.length
					? `their words: ${m.userLanguageTags.join(", ")}`
					: null,
				m.temporalContext ?? null,
			]
				.filter(Boolean)
				.join("; ")
		);
		parts.push(
			`Their recent moments, newest first:\n${lines.map((l) => `- ${l}`).join("\n")}`
		);
	} else if (!input.profile) {
		parts.push("Nothing yet: this is the start.");
	}
	if (input.intake) {
		const hints: string[] = [];
		if (input.intake.disclosureStyle) {
			hints.push(DISCLOSURE[input.intake.disclosureStyle]);
		}
		if (input.intake.emotionAwareness) {
			hints.push(AWARENESS[input.intake.emotionAwareness]);
		}
		parts.push(
			`From their sign-up, a hint to check against what they say: they ${hints.join(", and ")}. Never mention this.`
		);
	}
	return parts.join("\n\n");
}

const RECALL_CHARS = 600;

export function recallLine(
	m: {
		text: string;
		createdAt: number;
		entryType: string;
		weak?: boolean;
		item?: { text: string; told: boolean };
		corrected?: string[];
	},
	now: number
): string | null {
	const words = m.text
		.split("\n\n")
		.filter((p) => !p.startsWith("emotion: "))
		.join("\n\n")
		.trim();
	if (!words) {
		return null;
	}
	const cut =
		words.length > RECALL_CHARS ? `${words.slice(0, RECALL_CHARS)}…` : words;
	const notes = [toldLine(m.item), correctedLine(m.corrected)].filter(Boolean);
	return `${when(m, now)}${m.weak ? ` ${FAINT_LINK}` : ""}: ${cut}${notes.map((n) => ` (${n})`).join("")}`;
}

export function renderRecall(lines: string[]): string {
	if (!lines.length) {
		return "";
	}
	return `Past moments that may connect to what they just said. Bring one up only if it truly fits:\n${lines.map((l) => `- ${l}`).join("\n")}`;
}

/**
 * One line of Talk's tool block (#1250): the tool, when it helps, and for a
 * kit item the kit it came from, never its maker or how anyone else used it.
 */
export function toolLine(tool: {
	kit?: string;
	name: string;
	whenToUse: string;
}): string {
	const from = tool.kit
		? ` (from "${tool.kit}", a support kit they installed)`
		: " (their own)";
	return `${tool.name}: ${tool.whenToUse}${from}`;
}

const TOOLS_RULES = [
	"Name one only when they describe a moment it fits or ask what might help, in your own words, as something they could try if they want; never suggest one unasked",
	"For an item from a support kit you may say it's from a kit they installed, never who made the kit or how anyone else used it",
	"Bring up a kit item at most once in this conversation, and no other kit item after it; if they turn it down or don't want it, never raise it again",
].join(". ");

/** Talk's tool block: the tools that best fit what they just said (#1250). */
export function renderTools(lines: string[]): string {
	if (!lines.length) {
		return "";
	}
	return `Things they have for moments like this one (${TOOLS_RULES}):\n${lines.map((l) => `- ${l}`).join("\n")}`;
}

export function talkSystem(
	agentSystem: string,
	memory: { memory: string; recall: string } | null,
	turns: AnthropicTurn[],
	cue: TalkCue,
	safety = ""
) {
	const prefix = [agentSystem, memory?.memory].filter(Boolean).join("\n\n");
	const tail = withCue(
		[memory?.recall, safety].filter(Boolean).join("\n\n"),
		turns,
		cue
	);
	return [
		...(prefix
			? [
					{
						cache_control: { type: "ephemeral" as const },
						text: prefix,
						type: "text" as const,
					},
				]
			: []),
		...(tail ? [{ text: tail, type: "text" as const }] : []),
	];
}

export function renderEarlier(
	lines: { role: "person" | "companion"; text: string }[]
): string {
	const thread = lines
		.map((l) => `${l.role === "person" ? "Them" : "You"}: ${l.text}`)
		.join("\n");
	return `This talk so far. They saw their mirror and came back to say more; pick up where it left off, without greeting them as if new or going over it again:\n${thread}`;
}

export function renderCheckIn(checkIn: {
	answer: string;
	question: string;
}): string {
	return `They opened this talk from a check-in, right after answering it. It asked them: "${checkIn.question}" They answered: "${checkIn.answer}". Start from there: they don't need to explain it again, and don't read the check-in back to them word for word.`;
}
