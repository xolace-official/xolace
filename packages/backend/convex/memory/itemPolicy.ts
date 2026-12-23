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

export interface ProposedItem {
	event?: MemoryItemEvent;
	importance: number;
	moment?: MemoryItemMoment;
	origin: Infer<typeof memoryItemOriginValidator>;
	quote?: string;
	sameAs?: string;
	text: string;
	tool?: MemoryItemTool;
	type: Infer<typeof memoryItemTypeValidator>;
	updates?: string;
}

export interface SessionSource {
	crisis: boolean;
	day?: string;
	peopleOnly: boolean;
	text: string;
}

export const MAX_QUOTE_CHARS = 240;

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
		if (
			(item.type === "tool" || item.type === "upcoming_event") &&
			item.origin !== "stated"
		) {
			return [];
		}
		if (item.type === "upcoming_event" && !isDated(item, source.day)) {
			return [];
		}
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
		return [source.peopleOnly ? { ...item, quote: undefined } : item];
	});
}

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

function withWhen(item: ProposedItem): ProposedItem {
	const { event, moment, ...rest } = item;
	return {
		...rest,
		...(event && item.type === "upcoming_event" ? { event } : {}),
		...(moment && item.type === "anticipated_moment" ? { moment } : {}),
	};
}

const asMoment = (item: ProposedItem): ProposedItem =>
	item.type === "anticipated_moment" ? { ...item, origin: "inferred" } : item;

function isDated(item: ProposedItem, day: string | undefined): boolean {
	const { event } = item;
	if (!(event && isEventDate(event.date))) {
		return false;
	}
	return day === undefined || event.recurs === "yearly" || event.date >= day;
}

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

export const plainWords = (text: string) =>
	text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

const normalized = (text: string) => ` ${plainWords(text)} `;

export const isTold = (item: {
	origin: "stated" | "inferred";
	status: "suggested" | "confirmed" | "declined";
	quote?: string;
}) =>
	item.status === "confirmed" ||
	(item.origin === "stated" && item.quote !== undefined);

const IDENTIFYING_DIGITS = 6;
const DATE = /\b(\d{1,4})[-./](\d{1,2})[-./](\d{1,4})\b/g;
const DIGIT_RUN = /\+?\d(?:[\s.-]?\d)*/g;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/u;
/** "A 20 minute walk" is a length of time, not a number on a street called Walk. */
const STREET =
	/\b\d{1,5}[a-z]?,?\s+(?!(?:minutes?|mins?|hours?|seconds)\b)(?:[\p{L}'-]+\s+){1,3}(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|close|crescent|court|ct|boulevard|blvd|way|place|pl|terrace|grove|gardens|square|sq|hill|row|mews|parade|walk)\b/iu;
const POSTCODE =
	/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b|\b[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/;

function isCalendarDay(year: string, month: number, day: number): boolean {
	const y = Number(year) + (year.length === 2 ? 2000 : 0);
	if (year.length === 3 || month < 1 || month > 12 || day < 1) {
		return false;
	}
	return day <= new Date(Date.UTC(y, month, 0)).getUTCDate();
}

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

const RELATIONS = new Set(
	`aunt auntie baby bestie bf boss boyfriend bro brother child classmate coach
	colleague counsellor counselor cousin coworker dad daddy daughter doctor ex
	father fiance fiancé fiancée flatmate friend gf girlfriend gran grandad
	grandma grandmother grandfather grandpa housemate husband kid landlady
	landlord lecturer manager mate mom mommy mother mum mummy nan neighbor
	neighbour nephew niece partner pastor roommate sibling sis sister son
	stepdad stepmom stepmum teacher therapist tutor uncle wife`.split(/\s+/)
);

const TWO_NAMES = /(\p{Lu}[\p{Ll}'’-]+)(?=\s+\p{Lu}[\p{Ll}'’-]+)/gu;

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

const HEALTH =
	/\b(?:diagnos|disorder|adhd|autis|asperger|bipolar|schizo|psychos|psychot|ptsd|ocd|depression|anorexi|bulimi|insomnia|dementia|alzheimer|parkinson|epilep|cancer|tumou?r|diabet|hiv|pregnan|miscarr|infertil|endometriosis|pcos|syndrome|chronic|migraine|asthma|arthritis|lupus|autoimmune|addict|alcoholi|rehab|overdos|self[- ]harm|suicid|therap|psychiatr|counsell?|medicat|medicine|meds\b|pills?\b|prescri|dosage|dose\b|\d+\s?mg\b|antidepress|ssri|snri|sertraline|fluoxetine|prozac|zoloft|citalopram|escitalopram|lexapro|venlafaxine|mirtazapine|lithium|quetiapine|olanzapine|diazepam|valium|xanax|alprazolam|lorazepam|propranolol|methylphenidate|ritalin|adderall)/i;

export const isHealthSpecific = (text: string) => HEALTH.test(text);

const SENSITIVE_DATE =
	/\b(?:died|dies|death|dead|deceased|passed away|passing|funeral|burial|grave|grief|griev|bereave|mourn|memorial|loss|lost (?:my|their|his|her|our)|anniversar|break ?up|broke up|split|divorc|separated|separation|dumped|miscarr|stillb|abortion|widow|orphan|no longer with|walked out|left (?:me|us|home)|ex\b|(?:'s|’s|is|has) gone\b(?! (?:for|to|on|out|away|back|home|now|all)))/i;

export const isSensitiveDate = (text: string) => SENSITIVE_DATE.test(text);

const MEDICAL =
	/\b(?:surg\w*|operations?|op|hospital\w*|clinic\w*|doctors?|gp|dentist\w*|dental|scans?|mri|x-?rays?|biops\w*|chemo\w*|radiother\w*|ivf|smear|blood tests?|test results|consultant|specialist|physio\w*|check-?ups?)\b/i;

export const touchesCare = (words: (string | undefined)[]): boolean =>
	words.some(
		(w) =>
			w !== undefined &&
			(isSensitiveDate(w) || isHealthSpecific(w) || MEDICAL.test(w))
	);

export const tokensOf = (text: string): string[] =>
	text.toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? [];

export function wordsOf(text: string): Set<string> {
	return new Set(
		tokensOf(text)
			.map((w) => w.replace(POSSESSIVE_SUFFIX, ""))
			.filter((w) => w.length >= 2 && !isStopWord(w))
			.map(singular)
	);
}

const singular = (word: string) =>
	word.length > 3 && word.endsWith("s") && !word.endsWith("ss")
		? word.slice(0, -1)
		: word;

export function mentionsAll(writing: string[], entry: Set<string>): boolean {
	const held = wordsOf(writing.join(" "));
	return [...entry].every((w) => held.has(w));
}
