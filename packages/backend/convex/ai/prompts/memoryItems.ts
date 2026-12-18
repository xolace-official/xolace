/**
 * Memory item extraction prompt (#1078, ADR 0013): one Haiku call over a
 * user's new sessions, proposing small sentences about them (facts,
 * preferences, people, tools, upcoming events, anticipated moments), each
 * with the words it rests on.
 *
 * The extraction policy (`memory/itemPolicy.ts`) has the last word: what the
 * prompt asks for, the policy enforces after the call. Negative examples
 * only, per feedback_prompt_examples_cause_fixation: positive examples make
 * the model fixate on them.
 */

import { dateInWords } from "../../memory/eventPolicy";
import type { ProposedItem } from "../../memory/itemPolicy";
import type {
	MemoryItemEvent,
	MemoryItemMoment,
	MemoryItemOrigin,
	MemoryItemStatus,
	MemoryItemTool,
	MemoryItemType,
} from "../../memory/itemValidators";
import { momentOf } from "../../memory/momentPolicy";

/** One session's words to extract from, numbered from 1 in the prompt. */
export interface ExtractionSession {
	/**
	 * Their answer to a check-in's question (#1109: "What helped?"): the
	 * words are theirs alone, read as an answer to it.
	 */
	asked?: string;
	/** The session's calendar day, "YYYY-MM-DD", where they are. */
	day?: string;
	/**
	 * An elevated Talk: only who is in their life and what is coming up for
	 * them (#1084) may be kept.
	 */
	peopleOnly: boolean;
	text: string;
}

/** An item already kept, shown so a repeat is a sighting and a change a version. */
export interface KnownItem {
	/** An upcoming event's day (#1084), so a change of day is a new version. */
	event?: MemoryItemEvent;
	/** When an anticipated moment comes round (#1087), so a repeat is a sighting. */
	moment?: MemoryItemMoment;
	origin: MemoryItemOrigin;
	ref: string;
	status: MemoryItemStatus;
	text: string;
	type: MemoryItemType;
}

export interface ExtractionInput {
	doNotRecord: string[];
	known: KnownItem[];
	sessions: ExtractionSession[];
}

/** The item types extraction may write; later tickets add theirs. */
const EXTRACTED_TYPES = [
	"fact",
	"preference",
	"person",
	"tool",
	"upcoming_event",
	"anticipated_moment",
] as const;

/** Steps kept of a tool: what fits on a card, not a manual. */
const MAX_TOOL_STEPS = 6;
type ExtractedType = (typeof EXTRACTED_TYPES)[number];

const IMPORTANCE = { high: 0.9, low: 0.3, medium: 0.6 } as const;
const DEFAULT_IMPORTANCE = IMPORTANCE.medium;
/** A reply's importance as a weight; anything but the three words is medium. */
const importanceOf = (value: unknown): number =>
	typeof value === "string" && Object.hasOwn(IMPORTANCE, value)
		? IMPORTANCE[value as keyof typeof IMPORTANCE]
		: DEFAULT_IMPORTANCE;

const SYSTEM = `You keep a short list of memory items about one person who uses Xolace, a private app where they say how they feel. Each item is one plain sentence about them, in the third person ("They…", "Their sister is…"), that would still be true and useful weeks from now.

Item types:
- fact: something about their life or situation.
- preference: how they like things and what they don't want (what helps them is a tool).
- person: someone in their life, by relation and first name only.
- tool: something they did that they said helped them. Only when they said it helped, never a guess at what might. Its text names it and what it helps with. Also give "tool": "name", what it is in at most five words, as you would say it to them, starting lower case ("your walk round the block", "the box breathing"); "when_to_use", the kind of moment it helps in, said to them in their terms ("when your chest gets tight before work"); "steps", the few short steps they took, in order, each as a short instruction ("Step outside", "Walk to the corner and back"); "how_to_tell", how they could tell it helped, said to them as they said it ("your shoulders come down").
- upcoming_event: something on a day they named that is still to come (an interview, an exam, a hard anniversary). Only when they said it and named the day; never one you guess at. Its text says what it is and its day. Also give "event": "date", the day it falls on as YYYY-MM-DD, worked out from the session's day ("Thursday" is the next Thursday after it); "yearly": true only when they said it comes round every year (a birthday, the anniversary of a death); "name": what it is in at most five words, as you would say it to them, starting lower case ("your job interview", "Mum's surgery", "the move").
- anticipated_moment: a time that keeps coming back as hard for them, in their words about it in this session: a day of the week, a day of the month, a season of the year. Always origin "inferred": it is your guess that the time itself weighs, so give the quote of what they said about it, but never call it stated. Its text says when it comes round and what weighs then. Also give "moment": "every": "week", "month" or "year"; "on": for a week the weekday, 0 for Sunday to 6 for Saturday, for a month the day of it (1 to 31), for a year the month (1 to 12); "part": "morning", "afternoon", "evening" or "night", only when they said when in the day. When a known anticipated_moment comes up again, give it again with same_as. Never one about a death, a loss, a breakup, an anniversary or their health: a day like that is only ever an upcoming_event they stated.

For each item give:
- origin "stated" when they said it themselves, with "quote": their exact words, copied character for character from the session, as short as still shows it. Otherwise origin "inferred" and no quote.
- importance: "low", "medium" or "high", how much it matters to who they are.
- same_as: the ref of a known item it repeats, when it says the same thing again.
- updates: the ref of a known item it changes, when the same thing is now different (they moved, changed job, the event moved to another day).
- corrects: the ref of a known fact, person or preference they said is wrong ("it was my brother, not my dad"); the text is then what is true instead, origin "stated", and the quote their words saying so. Never for how they felt or a mood.

Never record:
- anything from a crisis or about harming themselves;
- from a session marked (people and upcoming events only), anything but the people they mentioned and the dated events they said are coming;
- anyone's surname or full name, only relation and first name ("their sister Ama Mensah" is wrong);
- ID, passport, account, card or phone numbers, email or street addresses;
- a diagnosis, condition or medicine they did not state themselves, never a guess about their health;
- anything on their do-not-record list, or a known item they declined;
- passing feelings or a one-off mood ("they were sad on Tuesday" is not an item);
- what Xolace or the companion said.

Prefer few, specific items. Record nothing rather than guess. Reply with JSON only:
{"items":[{"session":1,"type":"fact","text":"...","origin":"stated","quote":"...","importance":"medium","same_as":"i1","updates":"i2","corrects":"i3","tool":{"name":"...","when_to_use":"...","steps":["..."],"how_to_tell":"..."},"event":{"date":"YYYY-MM-DD","yearly":true,"name":"..."},"moment":{"every":"week","on":0,"part":"evening"}}]}
Leave out same_as, updates, corrects and quote when they don't apply, tool on anything but a tool, event on anything but an upcoming_event, and moment on anything but an anticipated_moment. {"items":[]} when there is nothing to keep.`;

/** Build the system and user prompt for one extraction call. */
/** One extraction call's prompt. */
export interface ExtractionPrompt {
	system: string;
	user: string;
}

export function buildExtractionPrompt(
	input: ExtractionInput
): ExtractionPrompt {
	const known = input.known.length
		? input.known
				.map(
					(k) =>
						`- ${k.ref} [${k.type}, ${k.origin}, ${k.status}]: ${k.text}${eventNote(k.event)}${momentNote(k.moment)}`
				)
				.join("\n")
		: "(none yet)";
	const forgotten = input.doNotRecord.length
		? input.doNotRecord.map((d) => `- ${d}`).join("\n")
		: "(empty)";
	const sessions = input.sessions
		.map(
			(s, i) =>
				`Session ${i + 1}${s.day ? `, ${dateInWords(s.day)}` : ""}${s.peopleOnly ? " (people and upcoming events only)" : ""}${s.asked ? `, their answer when Xolace checked in and asked "${s.asked}"` : ""}:\n${s.text}`
		)
		.join("\n\n");
	return {
		system: SYSTEM,
		user: `Known items:\n${known}\n\nTheir do-not-record list:\n${forgotten}\n\n${sessions}`,
	};
}

/** A known upcoming event's day, as the model is shown it. */
const eventNote = (event: MemoryItemEvent | undefined) =>
	event
		? ` (on ${event.date}${event.recurs === "yearly" ? ", every year" : ""})`
		: "";

/** When a known anticipated moment comes round, as the model is shown it. */
const momentNote = (moment: MemoryItemMoment | undefined) =>
	moment
		? ` (comes round: every ${moment.every}, on ${moment.on}${moment.part ? `, ${moment.part}` : ""})`
		: "";

/** One proposed item and the session (1-based) it came from. */
export interface ParsedItem {
	item: ProposedItem;
	session: number;
}

/**
 * The items a reply proposes, each checked against the shape: a type
 * extraction may write, a session it was given, a known ref for a link.
 * Anything else is dropped, never guessed at.
 */
export function parseExtractionReply(
	raw: string,
	known: { sessions: number; refs: string[] }
): ParsedItem[] {
	const items = jsonItems(raw);
	const refs = new Set(known.refs);
	const ref = (value: unknown) =>
		typeof value === "string" && refs.has(value) ? value : undefined;
	return items.flatMap((entry): ParsedItem[] => {
		if (typeof entry !== "object" || entry === null) {
			return [];
		}
		const e = entry as Record<string, unknown>;
		const text = typeof e.text === "string" ? e.text.trim() : "";
		const session = typeof e.session === "number" ? e.session : 0;
		// A correction of a known item is kept as one (#1082), never as an item.
		if (ref(e.corrects)) {
			return [];
		}
		if (
			!(text && isExtractedType(e.type) && Number.isInteger(session)) ||
			session < 1 ||
			session > known.sessions ||
			(e.origin !== "stated" && e.origin !== "inferred")
		) {
			return [];
		}
		const quote =
			typeof e.quote === "string" && e.quote.trim()
				? e.quote.trim()
				: undefined;
		const item: ProposedItem = {
			importance: importanceOf(e.importance),
			origin: e.origin,
			text,
			type: e.type,
			...(quote ? { quote } : {}),
			...(ref(e.same_as) ? { sameAs: ref(e.same_as) } : {}),
			...(ref(e.updates) ? { updates: ref(e.updates) } : {}),
		};
		if (e.type === "tool") {
			// A tool no one could find a moment for is no tool (#1079).
			const tool = toolOf(e.tool);
			return tool ? [{ item: { ...item, tool }, session }] : [];
		}
		if (e.type === "upcoming_event") {
			// An event with no day is no upcoming event (#1084).
			const event = eventOf(e.event);
			return event ? [{ item: { ...item, event }, session }] : [];
		}
		if (e.type === "anticipated_moment") {
			// A moment that never comes round can't be checked in on (#1087).
			const moment = momentOf(e.moment);
			return moment ? [{ item: { ...item, moment }, session }] : [];
		}
		return [{ item, session }];
	});
}

/** A known item the person said is wrong (#1082), and what is true instead. */
export interface ParsedCorrection {
	quote: string;
	ref: string;
	session: number;
	text: string;
}

/**
 * The corrections a reply proposes (#1082): each names a known item by ref,
 * a session it was given, the true sentence and their words saying so.
 * Anything short of that is dropped. Two may name one item: the caller keeps
 * the first its own checks admit.
 */
export function parseExtractionCorrections(
	raw: string,
	known: { sessions: number; refs: string[] }
): ParsedCorrection[] {
	const refs = new Set(known.refs);
	return jsonItems(raw).flatMap((entry): ParsedCorrection[] => {
		if (typeof entry !== "object" || entry === null) {
			return [];
		}
		const e = entry as Record<string, unknown>;
		const ref = typeof e.corrects === "string" ? e.corrects : "";
		const text = trimmed(e.text);
		const quote = trimmed(e.quote);
		const session = typeof e.session === "number" ? e.session : 0;
		if (
			!(refs.has(ref) && text && quote && Number.isInteger(session)) ||
			session < 1 ||
			session > known.sessions
		) {
			return [];
		}
		return [{ quote, ref, session, text }];
	});
}

/**
 * A tool's details from a reply: when to use it (required: it is what recall
 * finds it by), its steps, how to tell it worked and its name (#1108), left
 * out when missing or too long. Null without a moment.
 */
function toolOf(value: unknown): MemoryItemTool | null {
	if (typeof value !== "object" || value === null) {
		return null;
	}
	const t = value as Record<string, unknown>;
	const whenToUse = trimmed(t.when_to_use);
	if (!whenToUse) {
		return null;
	}
	const steps = (Array.isArray(t.steps) ? t.steps : [])
		.map(trimmed)
		.filter((step): step is string => step !== undefined)
		.slice(0, MAX_TOOL_STEPS);
	const howToTell = trimmed(t.how_to_tell);
	const name = nameOf(t.name);
	return {
		steps,
		whenToUse,
		...(howToTell ? { howToTell } : {}),
		...(name ? { name } : {}),
	};
}

/** The longest event or tool name kept: a few words, never a sentence. */
const EVENT_NAME_MAX = 40;

/** A name from a reply, on one line, or undefined when missing or too long. */
function nameOf(value: unknown): string | undefined {
	const name = trimmed(value)?.replace(/\s+/g, " ");
	return name && name.length <= EVENT_NAME_MAX ? name : undefined;
}

/**
 * An upcoming event's day from a reply, whether it is yearly and its name
 * (left out when missing or too long). Null without a day; whether it is one
 * on the calendar is the policy's call.
 */
function eventOf(value: unknown): MemoryItemEvent | null {
	if (typeof value !== "object" || value === null) {
		return null;
	}
	const e = value as Record<string, unknown>;
	const date = trimmed(e.date);
	if (!date) {
		return null;
	}
	const name = nameOf(e.name);
	return {
		date,
		...(name ? { name } : {}),
		...(e.yearly === true ? { recurs: "yearly" as const } : {}),
	};
}

/** A string, trimmed, or undefined when it is anything else or empty. */
const trimmed = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() ? value.trim() : undefined;

const isExtractedType = (value: unknown): value is ExtractedType =>
	EXTRACTED_TYPES.includes(value as ExtractedType);

/** The `items` array of the first JSON object in a reply, or none. */
/**
 * Whether a reply is a whole extraction answer, an `items` list (#1082
 * review): an empty one is an answer, a truncated or unreadable one is not,
 * and must not mark its sessions read.
 */
export function isExtractionReply(raw: string): boolean {
	const start = raw.indexOf("{");
	const end = raw.lastIndexOf("}");
	if (start === -1 || end <= start) {
		return false;
	}
	try {
		const parsed: unknown = JSON.parse(raw.slice(start, end + 1));
		return (
			typeof parsed === "object" &&
			parsed !== null &&
			Array.isArray((parsed as { items?: unknown }).items)
		);
	} catch {
		return false;
	}
}

function jsonItems(raw: string): unknown[] {
	const start = raw.indexOf("{");
	const end = raw.lastIndexOf("}");
	if (start === -1 || end <= start) {
		return [];
	}
	try {
		const parsed: unknown = JSON.parse(raw.slice(start, end + 1));
		const { items } = parsed as { items?: unknown };
		return Array.isArray(items) ? items : [];
	} catch {
		return [];
	}
}
