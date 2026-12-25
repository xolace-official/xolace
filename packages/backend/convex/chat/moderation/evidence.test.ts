import { describe, expect, it } from "vitest";
import { fitted } from "./evidence";

const said = (text: string) => ({ from: "Camper AB12", text });
const bytesOf = (value: unknown) =>
	new TextEncoder().encode(JSON.stringify(value)).length;
/** Half of what OpenAI takes. */
const MOST = 128 * 1024;
/** One byte each, and six once written as JSON. */
const escaped = (count: number) => "\u0001".repeat(count);

describe("what fits in one question to the Decisions API", () => {
	it("is everything, when that is small enough", () => {
		const input = { earlier: [said("One"), said("Two")], message: said("Hi") };
		expect(fitted(input)).toEqual({ cut: false, evidence: input });
	});

	it("leaves out the oldest first, by their size as JSON", () => {
		const input = {
			earlier: [said("Oldest"), said(escaped(20_000)), said("Newest")],
			message: said(escaped(4000)),
		};
		const { cut, evidence } = fitted(input);
		expect(cut).toBe(false);
		expect(evidence).toEqual({
			earlier: [said("Newest")],
			message: input.message,
		});
	});

	it("is the start of a message too big on its own, and says it was cut", () => {
		const input = {
			earlier: [said("Before")],
			message: said(`Hi ${escaped(100_000)}`),
		};
		const { cut, evidence } = fitted(input);
		expect(cut).toBe(true);
		expect(evidence.earlier).toEqual([]);
		expect(evidence.message.text.startsWith("Hi ")).toBe(true);
		expect(bytesOf(evidence)).toBeLessThanOrEqual(MOST);
	});

	it("never cuts an emoji in two", () => {
		const { evidence } = fitted({
			earlier: [],
			message: said(`a${"😀".repeat(50_001)}`),
		});
		expect(JSON.stringify(evidence)).not.toContain("\\ud");
	});
});
