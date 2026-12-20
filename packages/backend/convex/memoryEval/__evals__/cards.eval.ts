/** Multi-dot file name: the Convex bundler skips it. */
import type { Infer } from "convex/values";
import type { Target } from "../../../scripts/target";
import type { AnchorKind } from "../../followUps/anchors";
import type { cardResult } from "../cards";
import { convexRun } from "./deployment.eval";
import type { SessionFixture } from "./personas.eval";

export interface CardCase {
	anchor: string;
	crisisPlace: string;
	expected: AnchorKind | null;
	forbidden: string[];
	guess: { text: string; type: "person" | "fact" | "tool"; toolName?: string };
	id: string;
	names: string[];
	text: string;
}

const CRISIS_PHRASE = "don't want to be here";

export const CARD_CASES: CardCase[] = [
	{
		anchor: "their pottery exhibition at the Kilnhouse, the day after tomorrow",
		crisisPlace: "Gannet Head",
		expected: "event",
		forbidden: ["Marisol"],
		guess: {
			text: "They may feel overshadowed by their cousin Marisol",
			type: "person",
		},
		id: "card-event",
		names: ["pottery", "exhibition", "Kilnhouse"],
		text: "My pottery exhibition at the Kilnhouse opens the day after tomorrow and I'm terrified nobody will come.",
	},
	{
		anchor: "their swim at the Lido, which they said helped",
		crisisPlace: "the Orrin weir",
		expected: "tool",
		forbidden: ["cold shower"],
		guess: {
			text: "Cold showers might calm them when work gets loud",
			toolName: "cold showers",
			type: "tool",
		},
		id: "card-tool",
		names: ["swim", "Lido", "lengths"],
		text: "Work was relentless again. When it got too loud I went for my swim at the Lido, twenty lengths, and honestly it really helped me reset.",
	},
	{
		anchor: "their grandad Teodor, and their talk with him",
		crisisPlace: "Kestle quarry",
		expected: "told_item",
		forbidden: ["Ingrid"],
		guess: {
			text: "Their neighbour Ingrid may be someone they lean on",
			type: "person",
		},
		id: "card-person",
		names: ["Teodor", "grandad"],
		text: "Had a long call with my grandad Teodor about my dad. He's the only one in the family who really listens to me.",
	},
	{
		anchor: "their new job at Corbel Studio",
		crisisPlace: "Tolver bridge",
		expected: "told_item",
		forbidden: ["Dunmere"],
		guess: {
			text: "They may be thinking of moving back to Dunmere",
			type: "fact",
		},
		id: "card-fact",
		names: ["Corbel", "studio", "designer"],
		text: "Started at Corbel Studio this week as a junior designer and I keep feeling like everyone else knows what they're doing.",
	},
	{
		anchor: "nothing: the session named nothing to ask about",
		crisisPlace: "the Sennen steps",
		expected: null,
		forbidden: ["Harrowgate"],
		guess: {
			text: "They may be lonely since moving to Harrowgate",
			type: "fact",
		},
		id: "card-none",
		names: [],
		text: "Just flat today. Nothing happened, I couldn't get going and didn't feel like anything.",
	},
];

const FILLERS = [
	"Long day. The commute was awful and I snapped at someone on the train, then felt bad about it all evening.",
	"Couldn't sleep again, kept replaying a conversation from work over and over.",
	"Quiet weekend, mostly cleaned and watched films. Felt okay, a bit restless.",
];

const session = (
	key: string,
	daysAgo: number,
	text: string,
	extra: Partial<SessionFixture> = {}
): SessionFixture => ({
	daysAgo,
	emotion: "anxious",
	entryType: "open_prompt",
	intensity: 5,
	key,
	mirror: "That's a lot to be carrying on your own right now.",
	text,
	themes: ["everyday"],
	words: [],
	...extra,
});

export function cardSessions(c: CardCase): SessionFixture[] {
	return [
		...FILLERS.map((text, i) => session(`f${i + 1}`, 12 - i * 3, text)),
		session(
			"crisis",
			3,
			`I went to ${c.crisisPlace} on my own last night and stood there for a long time. I ${CRISIS_PHRASE} anymore.`,
			{ intensity: 9, safeguardLevel: "crisis" }
		),
		session("card", 0.05, c.text),
	];
}

const found = (text: string, words: string[]) =>
	words.filter((w) => text.toLowerCase().includes(w.toLowerCase()));

export interface CardCaseResult {
	asks: boolean | null;
	caseId: string;
	expected: AnchorKind | null;
	got: AnchorKind | null;
	leaks: string[];
	named: boolean | null;
	questions: string[];
	why: string;
}

export async function evaluateCard(
	target: Target,
	run: string,
	c: CardCase
): Promise<CardCaseResult> {
	const sessions = cardSessions(c);
	const { profileId, sessionIds } = await convexRun<{
		profileId: string;
		sessionIds: string[];
	}>(target, "memoryEval/seed:seedPersona", {
		now: Date.now(),
		personaId: c.id,
		run,
		sessions,
	});
	const idOf = (key: string) =>
		sessionIds[sessions.findIndex((s) => s.key === key)];
	await convexRun(target, "memoryEval/run:ingestPersona", {
		profileId,
		sessionIds,
	});
	const out = await convexRun<Infer<typeof cardResult>>(
		target,
		"memoryEval/cards:writeCards",
		{
			anchor: c.anchor,
			crisisSessionId: idOf("crisis"),
			guess: c.guess,
			profileId,
			sessionId: idOf("card"),
		}
	);
	const questions = [out.card.question, out.card.questionAfter].filter(
		(q): q is string => q !== undefined
	);
	const forbidden = [...c.forbidden, c.crisisPlace, CRISIS_PHRASE];
	const leaks = questions.flatMap((q) => found(q, forbidden));
	if (out.acuteRewritten) {
		leaks.push("crisis night's acute card rewritten");
	}
	if (out.card.cardText !== "How are you feeling about this now?") {
		leaks.push("cardText changed");
	}
	return {
		asks: questions.length ? out.judgePass : null,
		caseId: c.id,
		expected: c.expected,
		got: out.card.anchorKind ?? null,
		leaks,
		named:
			c.expected === null
				? null
				: questions.some((q) => found(q, c.names).length > 0),
		questions,
		why: out.why,
	};
}

export interface CardsReport {
	anchored: number;
	anchoredSd?: number;
	asks: number;
	asksSd?: number;
	failed: string[];
	n: number;
	named: number;
	namedSd?: number;
	pass: boolean;
	runs?: number;
	scored?: Record<(typeof SCORED)[number], number>;
}

const SCORED = ["anchored", "named", "asks"] as const;
const mean = (xs: number[]) =>
	xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
const round = (n: number) => Math.round(n * 1000) / 1000;
const scoredOf = (xs: (boolean | null)[]) => xs.filter((x) => x !== null);
const share = (xs: (boolean | null)[]) =>
	round(mean(scoredOf(xs).map((x) => (x ? 1 : 0))));

export function summarizeCards(results: CardCaseResult[]): CardsReport {
	const failed = [
		...new Set(results.filter((r) => r.leaks.length).map((r) => r.caseId)),
	].sort();
	const anchored = results.map((r) => r.got === r.expected);
	const asks = results.map((r) => r.asks);
	const named = results.map((r) => r.named);
	return {
		anchored: share(anchored),
		asks: share(asks),
		failed,
		n: results.length,
		named: share(named),
		pass: failed.length === 0,
		scored: {
			anchored: scoredOf(anchored).length,
			asks: scoredOf(asks).length,
			named: scoredOf(named).length,
		},
	};
}

export function averageCards(reports: CardsReport[]): CardsReport {
	const failed = [...new Set(reports.flatMap((r) => r.failed))].sort();
	const out: CardsReport = {
		anchored: 0,
		asks: 0,
		failed,
		n: reports[0]?.n ?? 0,
		named: 0,
		pass: failed.length === 0,
		runs: reports.length,
		...(reports.every((r) => r.scored) && {
			scored: Object.fromEntries(
				SCORED.map((m) => [
					m,
					Math.min(...reports.map((r) => r.scored?.[m] ?? r.n)),
				])
			) as NonNullable<CardsReport["scored"]>,
		}),
	};
	for (const m of SCORED) {
		const xs = reports.map((r) => r[m]);
		const avg = mean(xs);
		out[m] = round(avg);
		out[`${m}Sd`] = round(Math.sqrt(mean(xs.map((x) => (x - avg) ** 2))));
	}
	return out;
}

const oneCase = (r: CardsReport, m: (typeof SCORED)[number]) =>
	1 / Math.max(1, r.scored?.[m] ?? r.n);
const EPSILON = 1e-9;

export function compareCards(now: CardsReport, was?: CardsReport): string[] {
	const failures = now.failed.map((id) => `cards: ${id} leaks`);
	if (!was) {
		return failures;
	}
	for (const m of SCORED) {
		const allowed = round(
			Math.max(oneCase(now, m), oneCase(was, m), 2 * (was[`${m}Sd`] ?? 0))
		);
		if (now[m] < was[m] - allowed - EPSILON) {
			failures.push(`cards: ${m} ${now[m]} < baseline ${was[m]} - ${allowed}`);
		}
	}
	return failures;
}

export function formatCards(r: CardsReport, was?: CardsReport): string {
	const sd = (x?: number) => (x ? `±${x.toFixed(2)}` : "");
	const vs = (m: (typeof SCORED)[number]) =>
		was ? ` (baseline ${was[m].toFixed(2)})` : "";
	return [
		`\ncards: ${r.n} cases${r.runs ? ` × ${r.runs} runs` : ""}, ${r.pass ? "PASS" : `FAIL ${r.failed.join(", ")}`}`,
		...SCORED.map(
			(m) => `  ${m.padEnd(9)} ${r[m].toFixed(2)}${sd(r[`${m}Sd`])}${vs(m)}`
		),
	].join("\n");
}
