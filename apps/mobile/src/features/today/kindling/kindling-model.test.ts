import { describe, expect, it } from "vitest";
import {
	keepKindling,
	kindlingView,
	newlyTended,
	syncTend,
	type TwigView,
	tendStart,
} from "./kindling-model";

const twig = (
	state: TwigView["state"],
	title: string,
	length = "A FEW MINUTES"
): TwigView => ({ id: title, length, state, title });

describe("kindlingView", () => {
	it("is none with no kindling, or one with no steps", () => {
		expect(kindlingView(null)).toBeNull();
		expect(
			kindlingView({ twigs: [] } as unknown as Parameters<
				typeof kindlingView
			>[0])
		).toBeNull();
	});
});

describe("newlyTended", () => {
	it("finds a step done since Today last showed it", () => {
		expect(
			newlyTended(["done", "pending", "pending"], ["done", "done", "pending"])
		).toBe(1);
	});
});

describe("syncTend (Today's path trailing the server)", () => {
	const start = tendStart("k1", ["done", "pending", "pending"]);

	it("holds back a step tended elsewhere, to celebrate in front", () => {
		const step = syncTend(start, "k1", ["done", "done", "pending"]);
		expect(step).toMatchObject({ changed: false, reset: false });
		expect(step?.next.shown).toEqual(["done", "pending", "pending"]);
		expect(
			newlyTended(step?.next.shown ?? [], ["done", "done", "pending"])
		).toBe(1);
		expect(
			syncTend(step?.next ?? start, "k1", ["done", "done", "pending"])
		).toBeNull();
	});

	it("resets on a new kindling", () => {
		const step = syncTend(start, "k2", [
			"pending",
			"pending",
			"pending",
			"pending",
		]);
		expect(step).toMatchObject({ changed: true, reset: true });
		expect(step?.next).toEqual(
			tendStart("k2", ["pending", "pending", "pending", "pending"])
		);
	});
});

describe("keepKindling (the last snapshot once the server closes it)", () => {
	const last = {
		id: "k1",
		twigs: [twig("done", "a"), twig("done", "b"), twig("pending", "c")],
	};
	const open = { closed: false, seen: false, view: last };
	const ended = (
		states: Record<string, TwigView["state"]>,
		completed = true,
		id = "k1"
	) => ({ completed, id, states });

	it("keeps the server's kindling, and changes nothing while it's the same", () => {
		expect(keepKindling(null, last, undefined, true)).toEqual(open);
		expect(keepKindling(open, { ...last }, undefined, true)).toBeUndefined();
	});

	it("keeps the last snapshot when the last step was tended, so the final tend plays", () => {
		const kept = keepKindling(
			open,
			null,
			ended({ a: "done", b: "done", c: "done" }),
			false
		);
		expect(kept?.closed).toBe(true);
		expect(kept?.view.twigs.map((t) => t.state)).toEqual([
			"done",
			"done",
			"done",
		]);
		expect(kept?.seen).toBe(false);
		expect(keepKindling(kept ?? null, null, undefined, false)).toBeUndefined();
	});

	it("drops it when Plus lapses (no outcome) or another kindling took its place", () => {
		expect(keepKindling(open, null, null, true)).toBeNull();
		expect(keepKindling(open, null, ended({}, true, "k2"), true)).toBeNull();
	});

	it("drops it on the next blur once Today has shown it", () => {
		const closed = keepKindling(open, null, ended({ c: "done" }), false);
		const seen = keepKindling(closed ?? null, null, undefined, true);
		expect(seen?.seen).toBe(true);
		expect(keepKindling(seen ?? null, null, undefined, true)).toBeUndefined();
		expect(keepKindling(seen ?? null, null, undefined, false)).toBeNull();
	});

	it("takes a new kindling over the kept one", () => {
		const closed = keepKindling(open, null, ended({ c: "done" }), true);
		const fresh = { id: "k2", twigs: [twig("pending", "d")] };
		expect(keepKindling(closed ?? null, fresh, undefined, true)).toEqual({
			closed: false,
			seen: false,
			view: fresh,
		});
	});
});
