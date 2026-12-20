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

export const isStopWord = (word: string): boolean => STOP_WORDS.has(word);

/** A full-text query of more terms than this is cut (Convex search's limit). */
const MAX_KEYWORD_TERMS = 16;
const MIN_TERM_LENGTH = 3;

const tokensOf = (text: string): string[] =>
	text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

export function keywordTerms(text: string): string[] {
	const named = new Set<string>();
	for (const m of text.matchAll(/(?<![.!?]\s|^)\b\p{Lu}[\p{L}']+/gu)) {
		named.add(m[0].toLowerCase());
	}
	const terms = contentTerms(text);
	if (terms.length <= MAX_KEYWORD_TERMS) {
		return terms;
	}
	const kept = new Set(
		[...terms]
			.sort(
				(a, b) =>
					Number(named.has(b)) - Number(named.has(a)) || b.length - a.length
			)
			.slice(0, MAX_KEYWORD_TERMS)
	);
	return terms.filter((t) => kept.has(t));
}

export function contentTerms(text: string): string[] {
	return [
		...new Set(
			tokensOf(text).filter(
				(t) => t.length >= MIN_TERM_LENGTH && !STOP_WORDS.has(t)
			)
		),
	];
}

const BM25_K1 = 1.2;
const BM25_B = 0.75;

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

const PROVISIONAL_RECALL_CALIBRATION = {
	cosine: 12,
	intercept: -4.2,
	keyword: 3.5,
} as const;

const WEAK_BELOW = 0.5;

export const isWeak = (score: number): boolean => score < WEAK_BELOW;

export const FAINT_LINK = "(a faint link: it may not connect)";

export type RecalledEpisode =
	| string
	| {
			text: string;
			weak?: boolean;
			item?: { text: string; told: boolean };
			corrected?: string[];
	  };

export function toldLine(item?: {
	text: string;
	told: boolean;
}): string | null {
	return item?.told ? `They told you: ${item.text}` : null;
}

export function correctedLine(corrected?: string[]): string | null {
	return corrected?.length
		? `They have since set this right, true now: ${corrected.join(" ")}`
		: null;
}

export function calibratedScore(signals: {
	cosine: number;
	keyword: number;
}): number {
	const model = PROVISIONAL_RECALL_CALIBRATION;
	const z =
		model.intercept +
		model.cosine * signals.cosine +
		model.keyword * signals.keyword;
	return 1 / (1 + Math.exp(-z));
}

export interface EpisodeTraits {
	createdAt?: number;
	key: string;
	primaryEmotion?: string;
	words: string[];
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const SAME_WEEK_OVERLAP = 0.3;
const ANY_TIME_OVERLAP = 0.6;

function overlap(a: string[], b: string[]): number {
	const left = new Set(a);
	const right = new Set(b);
	const shared = [...left].filter((w) => right.has(w)).length;
	const all = new Set([...left, ...right]).size;
	return all ? shared / all : 0;
}

function nearDuplicates(a: EpisodeTraits, b: EpisodeTraits): boolean {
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

export function pickVaried<T extends EpisodeTraits>(
	ranked: T[],
	limit: number,
	preferred: (a: T, b: T) => boolean
): T[] {
	const kept: T[] = [];
	for (const episode of ranked) {
		const same = kept.flatMap((k, at) =>
			nearDuplicates(k, episode) ? [at] : []
		);
		if (same.length === 0) {
			if (kept.length < limit) {
				kept.push(episode);
			}
			continue;
		}
		const [i] = same;
		const current = i === undefined ? undefined : kept[i];
		if (
			same.length === 1 &&
			i !== undefined &&
			current &&
			preferred(episode, current)
		) {
			kept[i] = episode;
		}
	}
	return kept;
}
