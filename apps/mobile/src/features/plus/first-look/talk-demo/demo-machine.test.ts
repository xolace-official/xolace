import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import {
	type DemoAction,
	type DemoState,
	demoReducer,
	finishedBy,
	initialDemoState,
	isSettling,
	openRefused,
	refusalOf,
} from "@/features/plus/first-look/talk-demo/demo-machine";

const run = (state: DemoState, ...actions: DemoAction[]) =>
	actions.reduce(demoReducer, state);

const open = () => run(initialDemoState(), { type: "OPENED" });

const RESOURCE = {
	label: "Crisis line",
	priority: 1,
	source: "crisis_line",
	type: "phone",
	value: "988",
} as const;

describe("opening on a demo that already ended", () => {
	const safety = (data: Record<string, unknown>) =>
		run(
			initialDemoState(),
			openRefused(new ConvexError({ code: "demo_safety", ...data }))
		);

	it("shows crisis support when the safeguard ended it, with what the server sent", () => {
		expect(safety({ resources: [RESOURCE] })).toMatchObject({
			phase: "safety",
			resources: [RESOURCE],
		});
	});

	it("still shows no offer when the resources don't read", () => {
		expect(safety({ resources: "nope" })).toMatchObject({
			phase: "safety",
			resources: [],
		});
		expect(safety({})).toMatchObject({ phase: "safety", resources: [] });
	});

	it("doesn't count it as finished again: that turn ended on an earlier screen", () => {
		expect(finishedBy(safety({ resources: [RESOURCE] }))).toBeNull();
	});

	it("stays a plain used demo for one that ended on a reply", () => {
		expect(
			run(
				initialDemoState(),
				openRefused(new ConvexError({ code: "demo_used" }))
			).phase
		).toBe("used");
	});

	it("knows a verdict still out from every other refusal", () => {
		expect(isSettling(new ConvexError({ code: "demo_settling" }))).toBe(true);
		expect(isSettling(new ConvexError({ code: "demo_used" }))).toBe(false);
		expect(isSettling(new Error("offline"))).toBe(false);
	});
});

describe("the reply", () => {
	const thinking = () =>
		run(open(), { type: "TRY" }, { transcript: "work again", type: "HEARD" });

	it("ends on crisis support when the safeguard trips", () => {
		const state = run(thinking(), {
			reply: {
				resources: [RESOURCE],
				route: "safety",
				safeguardLevel: "crisis",
			},
			type: "REPLIED",
		});
		expect(state).toMatchObject({ phase: "safety", resources: [RESOURCE] });
		expect(finishedBy(state)).toBe("safety");
	});
});

describe("refusalOf", () => {
	it("reads a spent demo or turn as used", () => {
		expect(refusalOf(new ConvexError({ code: "demo_used" }))).toBe("used");
		expect(refusalOf(new ConvexError({ code: "turn_taken" }))).toBe("used");
	});

	it("reads a timed-out demo as expired", () => {
		expect(refusalOf(new ConvexError({ code: "demo_expired" }))).toBe(
			"expired"
		);
	});

	it("reads anything else as an error", () => {
		expect(refusalOf(new ConvexError({ code: "demo_not_open" }))).toBe("error");
		expect(refusalOf(new Error("offline"))).toBe("error");
	});
});
