import type { Domain } from "../lib/understandingVocab";

export const OVERALL_KINDS = ["thread", "crowding"] as const;
export const DOMAIN_KINDS = ["say_vs_after", "relief", "absence"] as const;
export const INSIGHT_KINDS = [...OVERALL_KINDS, ...DOMAIN_KINDS] as const;
export type InsightKind = (typeof INSIGHT_KINDS)[number];
export const DIRECTIONS = ["lower", "higher", "none"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const isOverall = (kind: string) =>
	(OVERALL_KINDS as readonly string[]).includes(kind);

export interface InsightDraft {
	citedSessionIds: string[];
	direction: Direction;
	domains: Domain[];
	kind: InsightKind;
	text: string;
}

export interface CitableSession {
	at: number;
	checkedIn: boolean;
	domains: Domain[];
	id: string;
	lighter: boolean;
}

export interface GateEvidence {
	domains: Map<
		Domain,
		{ steadiness: number; baseline: number; warming?: boolean }
	>;
	sessions: Map<string, CitableSession>;
}

const DAY = 86_400_000;
const SPAN_DAYS = 14;
const MIN_CHARS = 40;
const MAX_CHARS = 320;
const MIN_CONTENT_WORDS = 5;

const SENSITIVE = /\b(trauma\w*|abus\w*|neglect\w*|addict\w*)\b/i;
const CLINICAL =
	/\b(diagnos\w*|disorders?|symptoms?|clinical\w*|ptsd|bipolar|depression|therap\w*)\b/i;
const INTERNAL =
	/\b(intensity|classifier|confidence|steadiness score|session ids?)\b/i;
const GENERIC = [
	/\bit'?s (okay|ok|normal|valid|understandable)\b/i,
	/\bbe (gentle|kind|patient) (with|to) yourself\b/i,
	/\bremember (to|that)\b/i,
	/\bself[- ]care\b/i,
	/\byou'?re not alone\b/i,
	/\bjourney\b/i,
	/\bit (seems|sounds|looks) like\b/i,
	/\bweighing on you\b/i,
	/\bon your mind\b/i,
	/\bprioriti[sz]\w*\b/i,
	/\bups and downs\b/i,
	/\bnavigat\w*\b/i,
	/\bresilien\w*\b/i,
	/\b(might|may) (want|be worth|help) to\b/i,
	/\btake (some )?time for\b/i,
];

const MONTH =
	"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const DATE = new RegExp(
	`\\b(?:${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH})\\b`,
	"gi"
);
const MANY =
	"(?:\\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several)";
const NUM = `(?:one|${MANY})`;
const COUNT = new RegExp(
	`\\b(?:${NUM}\\s+(?:times|sessions?|conversations?)|${MANY}\\s+(?:of|out of)\\s+(?:your|the|those|these|them|its|last)|twice)\\b`,
	"i"
);
const QUOTE =
	/(?:^|[\s(—–-])['"‘“]([^'"‘’“”]{1,60}?)['"’”](?=[\s.,;:!?)—–-]|$)/g;
const MAX_QUOTES = 2;

const TEMPLATE_WORDS = new Set(
	(
		"steadiness usual normal normally heavier lighter heavy light lower higher below above lately recently " +
		"session sessions came come comes up times more less than any other part parts life been has have had " +
		"is was are were your you the of in on at to it its and or this that where sitting week weeks last " +
		"day days lowest highest point points score right now under over for with most often much very what " +
		"there still about things into been being lot quite some " +
		"self purpose future work studies love friendship family belonging health rest money home"
	).split(" ")
);

type Result = { ok: true } | { ok: false; reason: string };
const no = (reason: string): Result => ({ ok: false, reason });

function sideOf(
	steadiness: number,
	baseline: number
): "lower" | "higher" | "at" {
	if (steadiness < baseline) {
		return "lower";
	}
	if (steadiness > baseline) {
		return "higher";
	}
	return "at";
}

export function gateInsight(
	draft: InsightDraft,
	evidence: GateEvidence
): Result {
	const { kind, domains, text } = draft;
	const named = new Set(domains);
	const overall = isOverall(kind);
	if (
		overall
			? named.size < 2 || named.size !== domains.length
			: domains.length !== 1
	) {
		return no(
			overall
				? "An overall insight names two domains or more, each once."
				: `A ${kind} insight names one domain.`
		);
	}

	const ids = [...new Set(draft.citedSessionIds)];
	if (ids.length < 2) {
		return no("Cite at least two different sessions.");
	}
	const cited: CitableSession[] = [];
	for (const id of ids) {
		const session = evidence.sessions.get(id);
		if (!session) {
			return no(
				`Session ${id} can't be cited (burned, gone, or not in the evidence).`
			);
		}
		if (
			kind !== "relief" &&
			!overall &&
			!session.domains.some((d) => named.has(d))
		) {
			return no(`Session ${id} doesn't touch ${domains.join(" or ")}.`);
		}
		cited.push(session);
	}
	for (const d of domains) {
		if (!cited.some((s) => s.domains.includes(d))) {
			return no(`No cited session is about ${d}; cite at least one that is.`);
		}
		if (!evidence.domains.has(d)) {
			return no(`${d} has no score right now; leave it out.`);
		}
		if (evidence.domains.get(d)?.warming) {
			return no(
				`${d} is still warming up, so nothing naming it would show yet. Take it out of domains; you may still speak of it in the text.`
			);
		}
	}
	if ((overall || kind === "absence") && cited.length < 3) {
		return no("This kind rests on at least three cited sessions.");
	}
	const at = cited.map((s) => s.at);
	if (Math.max(...at) - Math.min(...at) < SPAN_DAYS * DAY) {
		return no(
			`That reframes one moment. Cite sessions spread across at least ${SPAN_DAYS} days.`
		);
	}
	if (kind === "relief" && !cited.some((s) => s.lighter)) {
		return no(
			"Nothing cited ended lighter, so it can't show where relief came from."
		);
	}
	if (kind === "say_vs_after" && cited.filter((s) => s.checkedIn).length < 2) {
		return no(
			"Cite at least two sessions with a later check-in, or it can't show what happened after."
		);
	}

	const lead = evidence.domains.get(domains[0]);
	if (lead && draft.direction !== "none") {
		const actual = sideOf(lead.steadiness, lead.baseline);
		if (actual !== draft.direction) {
			return no(
				`Wrong direction: ${domains[0]} is ${actual === "at" ? "at" : `${actual} than`} its usual right now.`
			);
		}
	}

	return textCheck(text, domains, evidence);
}

function textCheck(
	text: string,
	domains: Domain[],
	evidence: GateEvidence
): Result {
	const t = text.trim();
	if (t.length < MIN_CHARS) {
		return no("Too short to tell them anything.");
	}
	if (t.length > MAX_CHARS) {
		return no(`Too long; keep it under ${MAX_CHARS} characters.`);
	}
	if (SENSITIVE.test(t) || CLINICAL.test(t)) {
		return no("Uses a sensitive or clinical word.");
	}
	if (INTERNAL.test(t)) {
		return no("Uses internal numbers or terms the person never sees.");
	}
	if (GENERIC.some((re) => re.test(t))) {
		return no("Generic phrasing; say what their sessions show.");
	}

	if ((t.match(DATE) ?? []).length >= 2) {
		return no(
			"A list of dates is a log recap, not an insight. Say what it means."
		);
	}
	if (COUNT.test(t)) {
		return no(
			"A restated count is a log recap, not an insight. Say what it means."
		);
	}
	const quotes = new Set(
		[...t.matchAll(QUOTE)].map((m) => m[1].toLowerCase().trim())
	);
	if (quotes.size > MAX_QUOTES) {
		return no(
			"A string of their own quotes is a log recap, not an insight. Say what it means."
		);
	}

	const scores = new Set(
		domains.flatMap((d) => {
			const n = evidence.domains.get(d);
			return n ? [Math.round(n.steadiness), Math.round(n.baseline)] : [];
		})
	);
	if (
		(t.match(/\d+/g) ?? []).some(
			(n) => Number(n) >= 10 && scores.has(Number(n))
		)
	) {
		return no("Restates the score; the screen already shows it.");
	}

	const content = (t.toLowerCase().match(/[a-z']{3,}/g) ?? []).filter(
		(w) => !TEMPLATE_WORDS.has(w)
	);
	if (content.length < MIN_CONTENT_WORDS) {
		return no(
			"A template could write this from the score and counts; say what their sessions show."
		);
	}
	return { ok: true };
}

export interface LiveDomain {
	band: number;
	state: "warming" | "unlocked" | "settled";
	steadiness: number;
}

export function shownNow(
	row: { domains: Domain[]; direction?: Direction; scoresAt?: number[] },
	live: Map<Domain, LiveDomain>
): boolean {
	const { direction, scoresAt } = row;
	if (!(scoresAt && direction)) {
		return false;
	}
	const now: LiveDomain[] = [];
	for (const domain of row.domains) {
		const d = live.get(domain);
		if (!d || d.state === "warming") {
			return false;
		}
		now.push(d);
	}
	if (direction !== "none" && now[0]?.state !== "settled") {
		return false;
	}
	return now.every((d, i) => Math.abs(d.steadiness - scoresAt[i]) <= d.band);
}
