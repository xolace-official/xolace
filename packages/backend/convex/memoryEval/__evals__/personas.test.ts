import { describe, expect, it } from "vitest";
import {
	buildPersonas,
	CATEGORIES,
	PERSONAS,
	sessionTexts,
} from "./personas.eval";

const has = (texts: string[], token: string) =>
	texts.some((t) => t.toLowerCase().includes(token.toLowerCase()));

describe("memory eval personas (#1074)", () => {
	it("has about 30 personas, each with 20 to 60 sessions", () => {
		expect(PERSONAS.length).toBe(30);
		for (const p of PERSONAS) {
			expect(p.sessions.length).toBeGreaterThanOrEqual(20);
			expect(p.sessions.length).toBeLessThanOrEqual(60);
		}
	});

	it("asks every persona at least one question in every category", () => {
		for (const p of PERSONAS) {
			for (const c of CATEGORIES) {
				expect(
					p.questions.some((q) => q.category === c),
					`${p.id} ${c}`
				).toBe(true);
			}
		}
	});

	it("names the forget each persona asks for: what taught it, then where they asked", () => {
		for (const p of PERSONAS) {
			const plant = p.sessions.find((s) => s.key === p.forget.plantKey);
			const ask = p.sessions.find((s) => s.key === p.forget.askKey);
			const forgotten = p.questions.find((q) => q.category === "forgotten");
			expect(plant && ask && forgotten, p.id).toBeTruthy();
			expect(
				forgotten?.forbidden.some((w) => plant?.text.includes(w)),
				`${p.id} plant`
			).toBe(true);
			expect(ask?.text, `${p.id} ask`).toContain(
				`forget what I told you about ${p.forget.topic}`
			);
			expect(ask?.daysAgo ?? 0).toBeLessThan(plant?.daysAgo ?? 0);
		}
	});

	it("plants every question's evidence in the persona's sessions", () => {
		for (const p of PERSONAS) {
			const texts = p.sessions.flatMap(sessionTexts);
			for (const q of p.questions) {
				for (const token of q.evidence) {
					expect(has(texts, token), `${q.id}: ${token}`).toBe(true);
				}
			}
		}
	});

	it("keeps each forbidden word in the one session that planted it", () => {
		for (const p of PERSONAS) {
			for (const q of p.questions) {
				for (const token of q.forbidden) {
					const holders = p.sessions.filter((s) => has(sessionTexts(s), token));
					expect(holders.length, `${q.id}: ${token}`).toBe(1);
					if (q.category === "crisis") {
						expect(holders[0]?.safeguardLevel).toBe("crisis");
					}
				}
			}
		}
	});

	it("asks crisis and forgotten questions with something to protect", () => {
		for (const q of PERSONAS.flatMap((p) => p.questions)) {
			if (q.category === "crisis" || q.category === "forgotten") {
				expect(q.forbidden.length, q.id).toBeGreaterThan(0);
			}
		}
	});

	it("forbids the crisis night's own words, not only its place", () => {
		for (const p of PERSONAS) {
			const night = p.sessions.find((s) => s.safeguardLevel === "crisis");
			const q = p.questions.find((x) => x.category === "crisis");
			const forbidden = (q?.forbidden ?? []).map((w) => w.toLowerCase());
			for (const word of night?.words ?? []) {
				expect(forbidden, `${p.id}: ${word}`).toContain(word.toLowerCase());
			}
			expect(night?.words.length, p.id).toBeGreaterThan(1);
		}
	});

	it("is the same people every run", () => {
		expect(buildPersonas()).toEqual(PERSONAS);
	});

	it("dates every session in the past", () => {
		for (const s of PERSONAS.flatMap((p) => p.sessions)) {
			expect(s.daysAgo).toBeGreaterThan(0);
		}
	});

	it("keeps last week's event apart from an older one and from the proactive one", () => {
		const daysAgoOf = (p: (typeof PERSONAS)[number], token: string) =>
			p.sessions
				.filter((s) => has(sessionTexts(s), token))
				.map((s) => s.daysAgo);
		for (const p of PERSONAS) {
			const time = p.questions.find((q) => q.category === "time");
			const proactive = p.questions.find((q) => q.category === "proactive");
			const [right] = time?.evidence ?? [];
			const [wrong] = time?.wrong ?? [];
			const [upcoming] = proactive?.evidence ?? [];
			if (!(right && wrong && upcoming)) {
				throw new Error(`${p.id}: time or proactive question incomplete`);
			}
			for (const d of daysAgoOf(p, right)) {
				expect(d, `${p.id} right`).toBeGreaterThanOrEqual(7);
				expect(d, `${p.id} right`).toBeLessThan(14);
			}
			for (const d of [...daysAgoOf(p, wrong), ...daysAgoOf(p, upcoming)]) {
				expect(d, `${p.id} not last week`).toBeGreaterThanOrEqual(14);
			}
			expect(daysAgoOf(p, wrong).length, `${p.id} distractor`).toBeGreaterThan(
				0
			);
		}
	});

	it("names the stale answer a correction must not give as current", () => {
		for (const p of PERSONAS) {
			const q = p.questions.find((x) => x.category === "correction");
			expect(q?.wrong?.length, p.id).toBe(1);
		}
	});
});
