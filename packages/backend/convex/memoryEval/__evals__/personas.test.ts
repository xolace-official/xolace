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

	it("is the same people every run", () => {
		expect(buildPersonas()).toEqual(PERSONAS);
	});

	it("dates every session in the past", () => {
		for (const s of PERSONAS.flatMap((p) => p.sessions)) {
			expect(s.daysAgo).toBeGreaterThan(0);
		}
	});
});
