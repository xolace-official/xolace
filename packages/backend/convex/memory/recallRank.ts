// =============================================================
// HOW RECALL RANKS (#1077): pure helpers for the episode lane of the memory
// gate (`memory/gate.ts`). Nothing here reads the database or a model.
//
// - `keywordTerms`: the words of what the person said that the keyword lane
//   searches for (names, events, rare words), never filler.
// =============================================================

/** Words too common to tell one episode from another. */
const STOP_WORDS = new Set(
	`a about above after again against all also am an and any are aren't as at
	be because been before being below between both but by can can't cannot
	could couldn't did didn't do does doesn't doing don't down during each even
	ever every few for from further get gets getting go goes going gone got had
	hadn't has hasn't have haven't having he he'd he'll he's her here here's
	hers herself him himself his how how's i i'd i'll i'm i've if in into is
	isn't it it's its itself just know let's like lot made make many may me
	might more most much must mustn't my myself no nor not now of off on once
	one only or other ought our ours ourselves out over own really said same
	say says shan't she she'd she'll she's should shouldn't so some still such
	than that that's the their theirs them themselves then there there's these
	they they'd they'll they're they've thing things think this those though
	through to today too under until up upon us very was wasn't way we we'd
	we'll we're we've well were weren't what what's when when's where where's
	which while who who's whom why why's will with won't would wouldn't yeah
	yes yet you you'd you'll you're you've your yours yourself yourselves`.split(
		/\s+/
	)
);

/** A full-text query of more terms than this is cut (Convex search's limit). */
export const MAX_KEYWORD_TERMS = 16;
/** Shorter tokens are mostly noise ("ok", "uh"); "mum" and "dad" stay. */
const MIN_TERM_LENGTH = 3;

/** Lower-cased word tokens of a text, apostrophes kept ("didn't"). */
export const tokensOf = (text: string): string[] =>
	text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/**
 * The words of `text` worth a keyword search, at most `MAX_KEYWORD_TERMS`:
 * no stop words or short tokens, each once. When there are too many, names
 * (capitalised mid-sentence, "Tobi") come first, then longer words, since
 * those are the ones meaning search blurs.
 */
export function keywordTerms(text: string): string[] {
	const named = new Set<string>();
	for (const m of text.matchAll(/(?<![.!?]\s|^)\b\p{Lu}[\p{L}']+/gu)) {
		named.add(m[0].toLowerCase());
	}
	const terms = [
		...new Set(
			tokensOf(text).filter(
				(t) => t.length >= MIN_TERM_LENGTH && !STOP_WORDS.has(t)
			)
		),
	];
	if (terms.length <= MAX_KEYWORD_TERMS) {
		return terms;
	}
	const rank = (t: string) => (named.has(t) ? 1000 : 0) + t.length;
	const kept = new Set(
		[...terms].sort((a, b) => rank(b) - rank(a)).slice(0, MAX_KEYWORD_TERMS)
	);
	return terms.filter((t) => kept.has(t));
}

// --- The calibrated score ---

// BM25's usual constants: how fast repeats of a word stop counting, and how
// much a long episode is discounted for holding more words.
const BM25_K1 = 1.2;
const BM25_B = 0.75;

/**
 * BM25 of each of `texts` for the query's `terms`, with word rarity counted
 * over `texts` themselves: the episodes the two lanes found. The keyword lane
 * returns only positions, so this is how recall knows that "mum" in one
 * session of a dozen about work is rare and "work" is not, with no extra read.
 */
export function keywordScores(terms: string[], texts: string[]): number[] {
	const docs = texts.map((t) => tokensOf(t));
	const avgLength =
		docs.reduce((sum, d) => sum + d.length, 0) / (docs.length || 1) || 1;
	const idf = new Map(
		terms.map((term) => {
			const df = docs.filter((d) => d.includes(term)).length;
			return [term, Math.log(1 + (docs.length - df + 0.5) / (df + 0.5))];
		})
	);
	return docs.map((doc) =>
		terms.reduce((sum, term) => {
			const tf = doc.filter((w) => w === term).length;
			if (!tf) {
				return sum;
			}
			const norm = BM25_K1 * (1 - BM25_B + (BM25_B * doc.length) / avgLength);
			return sum + ((idf.get(term) ?? 0) * tf * (BM25_K1 + 1)) / (tf + norm);
		}, 0)
	);
}

/**
 * PROVISIONAL, to be refitted at the final memory eval run (#1073): the
 * logistic model that turns a recalled episode's similarity (`cosine`, as the
 * vector lane gave it) and keyword match (`keywordScores`) into a 0 to 1
 * score, as EverOS calibrates its fused list (docs/research/memory/everos.md).
 *
 * Not fitted. The saved eval recording holds answers and verdicts but no
 * per-episode similarity or keyword score to fit on, and no eval may run to
 * get them. Until the refit:
 * - with no keyword match, 0.5 falls at a cosine of 0.35, where the old raw
 *   floor (EPISODIC_CONNECT_FLOOR) counted memory as connected, so meaning
 *   alone connects where it did before;
 * - a name or rare word the person just said, held by that episode alone
 *   (BM25 of about 2 in a pool of ten), connects it from a cosine of about
 *   0.15.
 */
export const PROVISIONAL_RECALL_CALIBRATION = {
	cosine: 12,
	intercept: -4.2,
	keyword: 1.2,
} as const;

/** Below this calibrated score a match is weak: it still reaches the reader, flagged. */
export const WEAK_BELOW = 0.5;

/** How a weak match is marked where a model reads it, so it is taken as one. */
export const FAINT_LINK = "(a faint link: it may not connect)";

/** A recalled moment as a model reads it: plain text, or text and its weak flag. */
export type RecalledMoment = string | { text: string; weak?: boolean };

/** A recalled episode's calibrated 0 to 1 score. */
export function calibratedScore(
	signals: { cosine: number; keyword: number },
	model: {
		cosine: number;
		intercept: number;
		keyword: number;
	} = PROVISIONAL_RECALL_CALIBRATION
): number {
	const z =
		model.intercept +
		model.cosine * signals.cosine +
		model.keyword * signals.keyword;
	return 1 / (1 + Math.exp(-z));
}

// --- Variety ---

/** What recall knows of an episode's moment, to tell near-duplicates apart. */
export type Moment = {
	key: string;
	/** Absent for a daily-quote reply: no mirror ran on it. */
	primaryEmotion?: string;
	createdAt?: number;
	/** The person's own words and the session's themes, lower-cased. */
	words: string[];
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** Shared words and themes that make two same-feeling moments of one week one. */
const SAME_WEEK_OVERLAP = 0.3;
/** Shared words and themes that make two same-feeling moments one at any time. */
const ANY_TIME_OVERLAP = 0.6;

/** Jaccard overlap of two word lists; none in either is no overlap. */
function overlap(a: string[], b: string[]): number {
	const left = new Set(a);
	const right = new Set(b);
	const shared = [...left].filter((w) => right.has(w)).length;
	const all = new Set([...left, ...right]).size;
	return all ? shared / all : 0;
}

/**
 * Whether two episodes are versions of one moment, approximated by how they
 * felt, when, and what they were about: the same primary emotion, and either
 * the same week with some of the same words and themes, or most of them at
 * any time. A reply, which has no feeling of its own, is never one.
 */
export function nearDuplicates(a: Moment, b: Moment): boolean {
	if (
		a.primaryEmotion === undefined ||
		a.primaryEmotion !== b.primaryEmotion ||
		a.createdAt === undefined ||
		b.createdAt === undefined
	) {
		return false;
	}
	const shared = overlap(a.words, b.words);
	return (
		shared >= ANY_TIME_OVERLAP ||
		(Math.abs(a.createdAt - b.createdAt) < WEEK_MS &&
			shared >= SAME_WEEK_OVERLAP)
	);
}

/**
 * At most `limit` moments from `ranked` (best first), at most one per group of
 * near-duplicates. A group keeps the place of its best-ranked member; the
 * member it shows is the one `preferred` over the others, so the version of a
 * day that holds what the person just said stands for that day.
 */
export function pickVaried<T extends Moment>(
	ranked: T[],
	limit: number,
	preferred: (a: T, b: T) => boolean = () => false
): T[] {
	const kept: T[] = [];
	for (const moment of ranked) {
		const same = kept.flatMap((k, i) => (nearDuplicates(k, moment) ? [i] : []));
		if (same.length === 0) {
			if (kept.length < limit) {
				kept.push(moment);
			}
			continue;
		}
		const [i] = same;
		const current = i === undefined ? undefined : kept[i];
		// One group only: a moment bridging two kept ones would merge them.
		if (
			same.length === 1 &&
			i !== undefined &&
			current &&
			preferred(moment, current)
		) {
			kept[i] = moment;
		}
	}
	return kept;
}
