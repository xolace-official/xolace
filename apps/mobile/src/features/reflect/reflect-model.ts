import type { Resource } from "@xolace/backend/convex/lib/crisisResources";
import type { Doc } from "@xolace/backend/dataModel";
import {
	ERROR_CODES,
	openingTimeAt,
	type SessionErrorCode,
} from "@xolace/backend/shared";
import type { PlusStatus } from "@/features/purchases/plus-status";
import type { Reach } from "@/lib/connection/connection-model";
import type { OpeningLine, PendingEventPrompt } from "@/store/store";
import { COPY } from "./copy";
import { isRateLimitMessage } from "./session/session-service";
import type { ReflectionStateName } from "./session/types";

const WHITESPACE = /\s+/;
const ENDS_IN_SPACE = /\s$/;

export type ReflectStage =
	| "write"
	| "wait"
	| "land"
	| "mirror"
	| "next"
	| "heard";
export type CareStep = "main" | "res" | "breath";

const HOLDS_ARRIVALS = {
	heard: true,
	land: true,
	mirror: true,
	next: true,
	wait: true,
	write: true,
} as const satisfies Record<ReflectStage, boolean>;

export const holdsArrivals = (stage: ReflectStage): boolean =>
	HOLDS_ARRIVALS[stage];
export type Seg = readonly [text: string, pair: number];
export type MirrorLines = readonly (readonly Seg[])[];

export const SLOW_MS = 10_000;
export const MIN_WAIT_MS = 1600;
export const LAND_MS = 720;
const COUNTDOWN_FROM_MS = 30_000;
const SECOND_MS = 1000;

export function takeCountdown(remainingMs: number | null): string | null {
	if (remainingMs === null || remainingMs > COUNTDOWN_FROM_MS) {
		return null;
	}
	return `0:${String(Math.ceil(remainingMs / SECOND_MS)).padStart(2, "0")}`;
}

export const WRITE_SCREENS: ReadonlySet<ReflectionStateName> = new Set([
	"idle",
	"typing",
	"typing-nudge",
]);
const MIRROR_SCREENS: ReadonlySet<ReflectionStateName> = new Set([
	"mirror",
	"escalation",
	"clarify",
	"gave-up",
]);

export function stageOf(
	screen: ReflectionStateName,
	{
		heard = false,
		landing = false,
		refining = false,
	}: { heard?: boolean; landing?: boolean; refining?: boolean } = {}
): ReflectStage {
	if (heard) {
		return "heard";
	}
	if (WRITE_SCREENS.has(screen)) {
		return "write";
	}
	if (screen === "path-selection") {
		return "next";
	}
	if (MIRROR_SCREENS.has(screen)) {
		return landing ? "land" : "mirror";
	}
	if (screen === "processing" && refining) {
		return "mirror";
	}
	return "wait";
}

export function waitStageOf(
	processingStage: "connecting" | "writing" | undefined
): number {
	if (processingStage === "writing") {
		return 2;
	}
	return processingStage === "connecting" ? 1 : 0;
}

function withoutEmDash(text: string): string {
	return text
		.replace(/\s*—\s*/g, ", ")
		.replace(/ {2}/g, " ")
		.trim();
}

const SENTENCE = /[^.!?…]+(?:[.!?…]+["”’)]*|$)/g;

export function mirrorSentences(text: string): string[] {
	const clean = withoutEmDash(text);
	return (clean.match(SENTENCE) ?? [])
		.map((s) => s.trim())
		.filter((s) => s.length > 0);
}

const MIN_RUN = 3;
const MIN_CONTENT_CHARS = 4;
const SMALL = new Set([
	"about",
	"after",
	"been",
	"from",
	"have",
	"just",
	"like",
	"really",
	"that",
	"them",
	"then",
	"there",
	"they",
	"this",
	"what",
	"when",
	"with",
	"your",
]);

interface Token {
	end: number;
	start: number;
	word: string;
}

function tokens(text: string): Token[] {
	const out: Token[] = [];
	for (const m of text.matchAll(/[\p{L}\p{N}'’-]+/gu)) {
		const start = m.index ?? 0;
		out.push({
			end: start + m[0].length,
			start,
			word: m[0].toLowerCase().replace(/’/g, "'"),
		});
	}
	return out;
}

const hasContent = (run: Token[]) =>
	run.some((t) => t.word.length >= MIN_CONTENT_CHARS && !SMALL.has(t.word));

interface Match {
	a: [number, number];
	b: [number, number];
	pair: number;
}

function longestAt(
	mine: Token[],
	theirs: Token[],
	i: number,
	used: boolean[]
): { len: number; at: number } {
	let best = { at: -1, len: 0 };
	for (let j = 0; j < mine.length; j++) {
		let len = 0;
		while (
			i + len < theirs.length &&
			j + len < mine.length &&
			!used[j + len] &&
			theirs[i + len].word === mine[j + len].word
		) {
			len += 1;
		}
		if (len > best.len) {
			best = { at: j, len };
		}
	}
	return best;
}

function cut(
	text: string,
	ranges: { start: number; end: number; pair: number }[]
): Seg[] {
	const segs: Seg[] = [];
	let at = 0;
	const push = (piece: string, pair: number) => {
		if (piece) {
			segs.push([piece, pair]);
		}
	};
	for (const r of [...ranges].sort((x, y) => x.start - y.start)) {
		push(text.slice(at, r.start), -1);
		push(text.slice(r.start, r.end), r.pair);
		at = r.end;
	}
	push(text.slice(at), -1);
	return segs;
}

export function pairPhrases(
	yourWords: string,
	lines: readonly string[]
): { words: Seg[]; mirror: Seg[][] } {
	const mine = tokens(yourWords);
	const used: boolean[] = mine.map(() => false);
	const matches: Match[][] = lines.map(() => []);
	let pair = 0;
	lines.forEach((line, li) => {
		const theirs = tokens(line);
		let i = 0;
		while (i < theirs.length) {
			const { len, at } = longestAt(mine, theirs, i, used);
			const run = theirs.slice(i, i + len);
			if (len >= MIN_RUN && hasContent(run)) {
				for (let k = at; k < at + len; k++) {
					used[k] = true;
				}
				matches[li].push({
					a: [mine[at].start, mine[at + len - 1].end],
					b: [theirs[i].start, theirs[i + len - 1].end],
					pair,
				});
				pair += 1;
				i += len;
			} else {
				i += 1;
			}
		}
	});
	const words = cut(
		yourWords,
		matches.flat().map((m) => ({ end: m.a[1], pair: m.pair, start: m.a[0] }))
	);
	const mirror = lines.map((line, li) =>
		cut(
			line,
			matches[li].map((m) => ({ end: m.b[1], pair: m.pair, start: m.b[0] }))
		)
	);
	return { mirror, words };
}

const WRITE_IN = {
	base: 0.15,
	flashOut: 0.5,
	heavyStagger: 0.09,
	heavyWordIn: 0.6,
	lightAfter: 0.15,
	lightIn: 0.25,
	lightStagger: 0.3,
	stagger: 0.06,
	wordIn: 0.25,
} as const;
const ACTIONS_AFTER = { lit: 1.2, plain: 0.2 } as const;

export interface MirrorWord {
	order: number;
	pair: number;
	text: string;
}
export interface MirrorLine {
	pairs: number[];
	words: MirrorWord[];
}

const PUNCTUATION_ONLY = /^[^\p{L}\p{N}]+$/u;

function mirrorWords(lines: MirrorLines): MirrorLine[] {
	let order = 0;
	return lines.map((line) => {
		const words: MirrorWord[] = [];
		let joined = false;
		for (const [text, pair] of line) {
			const parts = text.split(WHITESPACE);
			for (const [k, w] of parts.entries()) {
				const last = words.at(-1);
				if (!w) {
					continue;
				}
				if (k === 0 && joined && last) {
					if (last.pair < 0 && pair >= 0 && PUNCTUATION_ONLY.test(last.text)) {
						last.pair = pair;
					}
					last.text += w;
				} else {
					words.push({ order, pair, text: w });
					order += 1;
				}
			}
			joined = !ENDS_IN_SPACE.test(text);
		}
		return { pairs: line.map((s) => s[1]).filter((p) => p >= 0), words };
	});
}

export function timeline(lines: MirrorLines, heavy: boolean) {
	const words = mirrorWords(lines);
	const total = words.reduce((n, l) => n + l.words.length, 0);
	const stagger = heavy ? WRITE_IN.heavyStagger : WRITE_IN.stagger;
	const wordIn = heavy ? WRITE_IN.heavyWordIn : WRITE_IN.wordIn;
	const writeEnd = WRITE_IN.base + total * stagger + WRITE_IN.wordIn;
	const order = heavy ? [] : [...new Set(words.flatMap((l) => l.pairs))];
	const lights = order.length > 0;
	const litAt = (pair: number) =>
		writeEnd +
		WRITE_IN.lightAfter +
		Math.max(0, order.indexOf(pair)) * WRITE_IN.lightStagger;
	const lastLit = lights ? litAt(order.at(-1) ?? 0) : writeEnd;
	const settle = lights
		? lastLit + WRITE_IN.lightIn + WRITE_IN.flashOut
		: writeEnd + wordIn;
	const actionsAt =
		writeEnd + (lights ? ACTIONS_AFTER.lit : ACTIONS_AFTER.plain);
	return {
		actionsAt,
		lastLit,
		lights,
		lines: words,
		litAt,
		settle,
		stagger,
		wordIn,
		writeEnd,
	};
}

export type Timeline = ReturnType<typeof timeline>;

const SEED_CHARS = 88;

function graphemes(text: string): string[] {
	if (typeof Intl.Segmenter !== "function") {
		return Array.from(text);
	}
	const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
	return Array.from(segmenter.segment(text), (s) => s.segment);
}

function clip(text: string): string {
	const chars = graphemes(text);
	return chars.length > SEED_CHARS
		? `${chars.slice(0, SEED_CHARS).join("").trimEnd()}…`
		: text;
}

/** What Reflect opened with, sent and kept exactly as it was shown. */
export type Opening = NonNullable<Doc<"sessions">["opening"]>;

const optionalRef = (ref: string | undefined) => (ref ? { ref } : {});

/** One of the questions Xolace picks from, as the phone has it. */
export interface PickedQuestion {
	questionId: string;
	text: string;
}

const pickedOpening = ({ questionId, text }: PickedQuestion): Opening => ({
	kind: "question",
	ref: questionId,
	source: "picked",
	text,
});

/** Their own line first, then a question they chose, late night, one picked for them, the default. */
export function openingFor({
	chosen,
	late,
	line,
	picked,
}: {
	chosen: Pick<
		PendingEventPrompt,
		"eventId" | "fromEntryId" | "keptId" | "text"
	> | null;
	late: boolean;
	line: OpeningLine | null;
	/** The next of the questions Xolace picks from, once the phone has them. */
	picked?: PickedQuestion;
}): Opening {
	const own = line?.text.trim().split("\n")[0]?.trim();
	if (line && own) {
		return {
			kind: "line",
			source: line.source,
			text: clip(own),
			...optionalRef(line.ref),
		};
	}
	const question = chosen?.text.trim();
	if (chosen && question) {
		const { eventId, fromEntryId, keptId } = chosen;
		if (keptId) {
			return { kind: "question", ref: keptId, source: "kept", text: question };
		}
		return {
			kind: "question",
			source: fromEntryId ? "library" : "monthly",
			text: question,
			...optionalRef(fromEntryId ?? eventId),
		};
	}
	if (late) {
		return { kind: "question", source: "late", text: COPY.write.prompt.late };
	}
	return picked
		? pickedOpening(picked)
		: { kind: "question", source: "default", text: COPY.write.prompt.evening };
}

/**
 * What "Ask me something else" puts in place of `opening`, or null when it isn't
 * offered: over a line of their own, or with no other question to ask.
 */
export function somethingElse(
	opening: Opening,
	questions: readonly PickedQuestion[] | undefined
): Opening | null {
	if (opening.kind === "line") {
		return null;
	}
	// Staff can write the same words in two questions.
	const next = questions?.find(
		(q) => q.questionId !== opening.ref && q.text !== opening.text
	);
	return next ? pickedOpening(next) : null;
}

/** Until then a night still belongs to the day before it, as `openingTimeAt` has it. */
const DAY_STARTS_AT = 4;

/** Tells one part of a day from another, and from the same part of another day. */
export function dayPartAt(at: Date, late: boolean): string {
	const day = new Date(at);
	day.setHours(at.getHours() - DAY_STARTS_AT);
	const part = late ? "late" : openingTimeAt(at.getHours());
	return `${day.toDateString()} ${part}`;
}

const XOLACE_CHOSE: ReadonlySet<Opening["source"]> = new Set([
	"default",
	"late",
	"picked",
]);

/**
 * What someone looking at `seen` sees next, now that Reflect would open with
 * `current`: only something they brought replaces it. The hour turning, or a
 * question arriving late, never does.
 */
export function stillSeen(seen: Opening | null, current: Opening): Opening {
	const keep = XOLACE_CHOSE.has(current.source) || sameOpening(seen, current);
	return seen && keep ? seen : current;
}

export const sameOpening = (a: Opening | null, b: Opening): boolean =>
	a?.source === b.source && a.text === b.text && a.ref === b.ref;

export interface ResourceRow {
	a11y: string;
	href: string | null;
	key: string;
	kind: Resource["type"];
	name: string;
	sub: string;
}

function hrefOf(r: Resource): string | null {
	switch (r.type) {
		case "phone":
			return `tel:${r.value.replace(/\s+/g, "")}`;
		case "email":
			return `mailto:${r.value}`;
		case "url":
			return r.value;
		default:
			return null;
	}
}

export function resourceRows(
	resources: readonly (string | Resource)[] | null | undefined
): ResourceRow[] {
	const rows = (resources ?? []).map((r, i): ResourceRow & { p: number } => {
		if (typeof r === "string") {
			return {
				a11y: r,
				href: null,
				key: `text-${i}`,
				kind: "text",
				name: r,
				p: Number.MAX_SAFE_INTEGER,
				sub: "",
			};
		}
		const sub = r.description ? `${r.value} · ${r.description}` : r.value;
		return {
			a11y: COPY.care.a11y[r.type](r.label, r.value),
			href: hrefOf(r),
			key: `${r.type}-${r.value}`,
			kind: r.type,
			name: r.label,
			p: r.priority,
			sub,
		};
	});
	return rows.sort((a, b) => a.p - b.p).map(({ p: _p, ...row }) => row);
}

/** "Offline" only when the device is; otherwise Xolace is the one that can't be reached. */
export function unreachableLine(
	reach: Exclude<Reach, "reachable">,
	held: boolean
): string {
	const lines = held ? COPY.wait.held : COPY.wait;
	return reach === "offline" ? lines.offline : lines.cantReach;
}

/** What the card under a stuck wait says. A held send hasn't gone, so it never says the words are in. */
export function stuckCard(reach: Reach, held: boolean): string {
	const { held: holding, slow, unreachableCard } = COPY.wait;
	if (reach === "reachable") {
		return held ? `${holding.slow} ${holding.card}` : slow;
	}
	return held ? holding.card : unreachableCard;
}

export interface WaitError {
	body: string;
	/** `unread`: nothing checked the words for risk, so the card offers help beside the retry. */
	kind: "rejected" | "limit" | "unread" | "failed";
}

export function waitError(
	message: string,
	plus: PlusStatus,
	code: SessionErrorCode | null = null
): WaitError {
	if (
		code === ERROR_CODES.safeguardRejected ||
		message === ERROR_CODES.safeguardRejected
	) {
		return { body: COPY.wait.rejected, kind: "rejected" };
	}
	const body = message || COPY.wait.failed;
	if (code === ERROR_CODES.entryUnread) {
		return { body: `${body} ${COPY.wait.unreadHelp}`, kind: "unread" };
	}
	const limited =
		code === ERROR_CODES.reflectionRateLimited || isRateLimitMessage(message);
	if (plus === "free" && limited) {
		return { body: `${body} ${COPY.wait.limitMore}`, kind: "limit" };
	}
	return { body, kind: "failed" };
}

const LINE_MAX = 80;
const LOOSE_END = /[\s,.;:!?…–—-]+$/u;

/** A peer line short enough for its tile, ending on a whole word. */
export function cutLine(text: string): string {
	const line = text.trim().replace(/\s+/g, " ");
	if (line.length <= LINE_MAX) {
		return line;
	}
	const space = line.lastIndexOf(" ", LINE_MAX);
	if (space > 0) {
		return `${line.slice(0, space).replace(LOOSE_END, "")}…`;
	}
	const chars = graphemes(line);
	return chars.length > LINE_MAX
		? `${chars.slice(0, LINE_MAX).join("").replace(LOOSE_END, "")}…`
		: line;
}
