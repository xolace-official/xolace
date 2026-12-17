import type { Infer } from "convex/values";
import { isEventDate } from "./eventPolicy";
import type {
	MemoryItemEvent,
	MemoryItemMoment,
	MemoryItemTool,
	memoryItemOriginValidator,
	memoryItemTypeValidator,
} from "./itemValidators";
import { momentOf } from "./momentPolicy";
import { isStopWord } from "./recallRank";

const WHITESPACE_RUN = /\s+/;
const POSSESSIVE_SUFFIX = /['’]s$/u;

// =============================================================
// THE EXTRACTION POLICY (#1078, spec #1073): what one session may teach
// memory, whatever the model proposed. Pure: the model is asked to follow
// the same rules, and this is the last word on what is kept.
//
// - Nothing from a crisis session; an elevated Talk yields people and
//   upcoming events only, and without their words.
// - A stated item rests on a quote of what they said; a quote they never
//   said makes it a guess (inferred), without the quote.
// - Other people only by relation and first name.
// - Never ID, account, card or phone numbers, email or street addresses.
// - Health specifics only when stated, never inferred.
// - Nothing on the user's do-not-record list.
// - A tool only when they said it helped (#1079), its steps and moment held
//   to the same rules as its sentence.
// - An upcoming event only when they said it (#1084), on a day of the
//   calendar, and not already past on the day they told it unless it comes
//   round every year. Only an upcoming event has a date.
// - An anticipated moment (#1087) only with when it comes round, always as
//   Xolace's guess, and never about a loss, a breakup or an anniversary:
//   a date that hurts comes only from their saying it (an upcoming event),
//   nor about their health. Only a moment has a recurrence.
// =============================================================

/** A memory item as the model proposed it, before it is kept. */
export interface ProposedItem {
	/** An upcoming event's day, and whether it comes every year (#1084). */
	event?: MemoryItemEvent;
	/** 0 to 1: how much it matters to who they are. */
	importance: number;
	/** When an anticipated moment comes round (#1087). */
	moment?: MemoryItemMoment;
	origin: Infer<typeof memoryItemOriginValidator>;
	/** The user's own words it rests on, when they said it. */
	quote?: string;
	/** The ref of a kept item this is another sighting of. */
	sameAs?: string;
	/** One sentence about the user, in Xolace's words. */
	text: string;
	/** A tool's details (#1079): when to use it, the steps, how to tell. */
	tool?: MemoryItemTool;
	type: Infer<typeof memoryItemTypeValidator>;
	/** The ref of a kept item this replaces (a new version). */
	updates?: string;
}

/** What the policy knows of the session an item came from. */
export interface SessionSource {
	/** A crisis session: it teaches memory nothing. */
	crisis: boolean;
	/** The session's calendar day, "YYYY-MM-DD", where they are. */
	day?: string;
	/**
	 * An elevated Talk: it teaches memory only who is in their life and what
	 * is coming up for them (#1084), never their words.
	 */
	peopleOnly: boolean;
	/** What the user said in it, the words a quote must be found in. */
	text: string;
}

/** A quote longer than this is cut to its start: evidence, not a transcript. */
export const MAX_QUOTE_CHARS = 240;

/**
 * The items of one session that memory may keep, each as it may be kept:
 * in order, dropped or with its quote and origin settled.
 */
export function admitItems(
	proposed: ProposedItem[],
	source: SessionSource,
	doNotRecord: string[]
): ProposedItem[] {
	if (source.crisis) {
		return [];
	}
	const said = normalized(source.text);
	return proposed.flatMap((p) => {
		const item = asMoment(withEvidence(withWhen(p), said));
		if (
			source.peopleOnly &&
			item.type !== "person" &&
			item.type !== "upcoming_event"
		) {
			return [];
		}
		// A tool rests on their saying it helped (#1079), an upcoming event on
		// their saying it is coming (#1084): never a guess.
		if (
			(item.type === "tool" || item.type === "upcoming_event") &&
			item.origin !== "stated"
		) {
			return [];
		}
		if (item.type === "upcoming_event" && !isDated(item, source.day)) {
			return [];
		}
		// A moment comes round on days the check-in can find (#1087), and is
		// never a date that hurts, nor a guess at their health.
		if (
			item.type === "anticipated_moment" &&
			!(
				item.moment &&
				momentOf(item.moment) &&
				!writingOf(item).some((w) => isSensitiveDate(w) || isHealthSpecific(w))
			)
		) {
			return [];
		}
		const writing = writingOf(item);
		const refused =
			writing.some((w) => holdsNumber(w) || holdsAddress(w)) ||
			namesSomeoneInFull(item) ||
			(item.origin === "inferred" && isHealthSpecific(item.text)) ||
			onDoNotRecord(item, doNotRecord);
		if (refused) {
			return [];
		}
		// An elevated Talk keeps who they mentioned, never what they said there.
		return [source.peopleOnly ? { ...item, quote: undefined } : item];
	});
}

/**
 * Whether an item's words are on the do-not-record list: it mentions all the
 * words of some entry. The save checks this again against the list as it is
 * then, since a forget can land while the model reads (#1081).
 */
export function onDoNotRecord(
	item: Pick<ProposedItem, "event" | "quote" | "text" | "tool">,
	doNotRecord: string[]
): boolean {
	const writing = writingOf(item);
	return doNotRecord.some((entry) => {
		const words = wordsOf(entry);
		return words.size > 0 && mentionsAll(writing, words);
	});
}

/**
 * Everything an item would keep in words: its sentence, quote and tool (its
 * name included, which the check-in's tool sheet says), and an upcoming
 * event's name, which an event check-in may say.
 */
export const writingOf = (
	item: Pick<ProposedItem, "quote" | "text" | "tool"> & {
		event?: { name?: string };
	}
): string[] => [
	item.text,
	item.quote ?? "",
	item.event?.name ?? "",
	...(item.tool
		? [
				item.tool.name ?? "",
				item.tool.whenToUse,
				...item.tool.steps,
				item.tool.howToTell ?? "",
			]
		: []),
];

/**
 * The item with a date only when it is an upcoming event, and a recurrence
 * only when it is an anticipated moment (#1087).
 */
function withWhen(item: ProposedItem): ProposedItem {
	const { event, moment, ...rest } = item;
	return {
		...rest,
		...(event && item.type === "upcoming_event" ? { event } : {}),
		...(moment && item.type === "anticipated_moment" ? { moment } : {}),
	};
}

/**
 * An anticipated moment is always Xolace's guess (#1087): their words stay
 * as its evidence, never as a claim they made it.
 */
const asMoment = (item: ProposedItem): ProposedItem =>
	item.type === "anticipated_moment" ? { ...item, origin: "inferred" } : item;

/**
 * Whether an upcoming event has a day on the calendar that is still to come
 * on `day`, the day they told it: a yearly one always comes round again.
 */
function isDated(item: ProposedItem, day: string | undefined): boolean {
	const { event } = item;
	if (!(event && isEventDate(event.date))) {
		return false;
	}
	// Calendar days in "YYYY-MM-DD" order as strings do.
	return day === undefined || event.recurs === "yearly" || event.date >= day;
}

/** The item with a quote they said, or as a guess without one. */
function withEvidence(item: ProposedItem, said: string): ProposedItem {
	const quote = item.quote?.trim();
	if (quote && said.includes(normalized(quote))) {
		return { ...item, quote: quote.slice(0, MAX_QUOTE_CHARS) };
	}
	if (item.origin === "stated") {
		return { ...item, origin: "inferred", quote: undefined };
	}
	return { ...item, quote: undefined };
}

/** Lower case, letters and digits only, single spaces: how items compare. */
export const plainWords = (text: string) =>
	text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

/** `plainWords`, padded so a quote matches only whole words. */
const normalized = (text: string) => ` ${plainWords(text)} `;

/**
 * Whether a reader may voice an item as theirs ("you told me"): they
 * confirmed it, or said it in words that were kept (its quote). An inferred
 * item may steer recall, never be voiced; nor may one from a Talk whose
 * words stay private, which keeps no quote.
 */
export const isTold = (item: {
	origin: "stated" | "inferred";
	status: "suggested" | "confirmed" | "declined";
	quote?: string;
}) =>
	item.status === "confirmed" ||
	(item.origin === "stated" && item.quote !== undefined);

// --- Numbers, email and street addresses ---

/** Digits that make a number identifying: phone, card, account or ID. */
const IDENTIFYING_DIGITS = 6;
/** A date written with dashes or dots, which reads as one run of digits. */
const DATE = /\b(\d{1,4})[-./](\d{1,2})[-./](\d{1,4})\b/g;
/** Digits with at most single spaces, dashes or dots between them. */
const DIGIT_RUN = /\+?\d(?:[\s.-]?\d)*/g;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/u;
const STREET =
	/\b\d{1,5}[a-z]?,?\s+(?:[\p{L}'-]+\s+){1,3}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|close|crescent|court|ct|boulevard|blvd|way|place|pl|terrace|grove|gardens|square|sq|hill|row|mews|parade|walk)\b/iu;
/** A UK postcode, or a US ZIP code beside a state. */
const POSTCODE =
	/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b|\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/;

/** Whether day, month and year make a day on the calendar. */
function isCalendarDay(year: string, month: number, day: number): boolean {
	const y = Number(year) + (year.length === 2 ? 2000 : 0);
	if (year.length === 3 || month < 1 || month > 12 || day < 1) {
		return false;
	}
	return day <= new Date(Date.UTC(y, month, 0)).getUTCDate();
}

/**
 * Whether a date-shaped number is a real date: year first (2027-03-12), or
 * day and month either way round before a year (12/03/2027). An ID shaped
 * like one (123-45-6789) is not, so its digits still count as one number.
 */
function isRealDate(a: string, b: string, c: string): boolean {
	if (a.length === 4) {
		return isCalendarDay(a, Number(b), Number(c));
	}
	if (a.length > 2 || c.length === 1) {
		return false;
	}
	return (
		isCalendarDay(c, Number(b), Number(a)) ||
		isCalendarDay(c, Number(a), Number(b))
	);
}

function holdsNumber(text: string): boolean {
	// A real date goes; any other date-shaped number counts as one run.
	const undated = text.replace(DATE, (date, a: string, b: string, c: string) =>
		isRealDate(a, b, c) ? " " : date.replace(/\D/g, "")
	);
	const runs = undated.match(DIGIT_RUN) ?? [];
	return runs.some(
		(run) => run.replace(/\D/g, "").length >= IDENTIFYING_DIGITS
	);
}

const holdsAddress = (text: string) =>
	EMAIL.test(text) || STREET.test(text) || POSTCODE.test(text);

// --- Other people: relation and first name only ---

/** Words for who someone is to the user, which a first name may follow. */
const RELATIONS = new Set(
	`aunt auntie baby bestie bf boss boyfriend bro brother child classmate coach
	colleague counsellor counselor cousin coworker dad daddy daughter doctor ex
	father fiance fiancé fiancée flatmate friend gf girlfriend gran grandad
	grandma grandmother grandfather grandpa housemate husband kid landlady
	landlord lecturer manager mate mom mommy mother mum mummy nan neighbor
	neighbour nephew niece partner pastor roommate sibling sis sister son
	stepdad stepmom stepmum teacher therapist tutor uncle wife`.split(/\s+/)
);

/**
 * Two capitalised words in a row: someone named by more than a first name.
 * It matches only the first word and looks ahead for the second, so the
 * pairs overlap: "Auntie Ama Mensah" is checked as "Auntie Ama" and as
 * "Ama Mensah", and a relation never hides the surname after it.
 */
const TWO_NAMES = /(\p{Lu}[\p{Ll}'’-]+)(?=\s+\p{Lu}[\p{Ll}'’-]+)/gu;

/**
 * Whether the item names someone in full. A person item may hold no two
 * capitalised words in a row, unless the first only says who they are ("My
 * Mum", "Auntie Ama"). Any other item may name a relation by first name
 * alone ("their boss John Smith" is refused), while a place or a company
 * ("New York") stays.
 */
function namesSomeoneInFull(item: ProposedItem): boolean {
	const writing = writingOf(item);
	return writing.some((text) =>
		[...text.matchAll(TWO_NAMES)].some((m) => {
			const first = (m[1] ?? "").toLowerCase();
			if (item.type === "person") {
				return !(isStopWord(first) || RELATIONS.has(first));
			}
			const before = text
				.slice(0, m.index)
				.trim()
				.split(WHITESPACE_RUN)
				.at(-1)
				?.toLowerCase()
				.replace(/[^\p{L}]/gu, "");
			return before !== undefined && RELATIONS.has(before);
		})
	);
}

// --- Health specifics ---

/** Stems of diagnoses, conditions, treatments and medicines. */
const HEALTH =
	/\b(?:diagnos|disorder|adhd|autis|asperger|bipolar|schizo|psychos|psychot|ptsd|ocd|depression|anorexi|bulimi|insomnia|dementia|alzheimer|parkinson|epilep|cancer|tumou?r|diabet|hiv|pregnan|miscarr|infertil|endometriosis|pcos|syndrome|chronic|migraine|asthma|arthritis|lupus|autoimmune|addict|alcoholi|rehab|overdos|self[- ]harm|suicid|therap|psychiatr|counsell?|medicat|medicine|meds\b|pills?\b|prescri|dosage|dose\b|\d+\s?mg\b|antidepress|ssri|snri|sertraline|fluoxetine|prozac|zoloft|citalopram|escitalopram|lexapro|venlafaxine|mirtazapine|lithium|quetiapine|olanzapine|diazepam|valium|xanax|alprazolam|lorazepam|propranolol|methylphenidate|ritalin|adderall)/i;

/** Whether a sentence says something specific about their health. */
export const isHealthSpecific = (text: string) => HEALTH.test(text);

// --- Dates that hurt (#1087) ---

/**
 * A loss, a death, a breakup, an anniversary: what a moment is never
 * guessed from. Such a day comes only from their stating it.
 */
const SENSITIVE_DATE =
	/\b(?:died|dies|death|dead|deceased|passed away|passing|funeral|burial|grave|grief|griev|bereave|mourn|memorial|loss|lost (?:my|their|his|her|our)|anniversar|break ?up|broke up|split|divorc|separated|separation|dumped|miscarr|stillb|abortion|widow|orphan|no longer with|walked out|left (?:me|us|home)|ex\b|(?:'s|’s|is|has) gone\b(?! (?:for|to|on|out|away|back|home|now|all)))/i;

/** Whether a sentence ties a time to a loss, a breakup or an anniversary. */
export const isSensitiveDate = (text: string) => SENSITIVE_DATE.test(text);

// --- Care no surface names ---

/**
 * Care a lock screen never names, past the health rule extraction keeps
 * items by: a procedure, a scan, a test, a clinic.
 */
const MEDICAL =
	/\b(?:surg\w*|operations?|op|hospital\w*|clinic\w*|doctors?|gp|dentist\w*|dental|scans?|mri|x-?rays?|biops\w*|chemo\w*|radiother\w*|ivf|smear|blood tests?|test results|consultant|specialist|physio\w*|check-?ups?)\b/i;

/**
 * Whether any of these words touch a loss, a breakup, their health or their
 * care: what no push names, and Telegram's reveal never quotes (#1112).
 */
export const touchesCare = (words: (string | undefined)[]): boolean =>
	words.some(
		(w) =>
			w !== undefined &&
			(isSensitiveDate(w) || isHealthSpecific(w) || MEDICAL.test(w))
	);

// --- The do-not-record list ---

/** Lower-cased word tokens, in order. */
export const tokensOf = (text: string): string[] =>
	text.toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? [];

/** The words that say what a text is about, singular, lower-cased. */
export function wordsOf(text: string): Set<string> {
	return new Set(
		tokensOf(text)
			.map((w) => w.replace(POSSESSIVE_SUFFIX, ""))
			.filter((w) => w.length >= 2 && !isStopWord(w))
			.map(singular)
	);
}

/** "walks" → "walk": plurals match their singular, as a person says either. */
const singular = (word: string) =>
	word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
		? word.slice(0, -1)
		: word;

/** Whether the item mentions every word of a do-not-record entry. */
export function mentionsAll(writing: string[], entry: Set<string>): boolean {
	const held = wordsOf(writing.join(" "));
	return [...entry].every((w) => held.has(w));
}
