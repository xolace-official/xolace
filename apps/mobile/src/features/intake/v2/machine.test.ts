import { describe, expect, it } from "vitest";
import type { SafetyResource } from "@/components/shared/safety-step";
import type { Reading } from "@/features/intake/v2/heard";
import {
	firstAnswerToOffer,
	type IntakeV2Action,
	type IntakeV2State,
	initialIntakeV2State,
	intakeV2Reducer,
} from "@/features/intake/v2/machine";

const start = () => initialIntakeV2State("Camper 4127");

const run = (state: IntakeV2State, ...actions: IntakeV2Action[]) =>
	actions.reduce(intakeV2Reducer, state);

const answered = () =>
	run(start(), { text: "I can't name it", type: "QUICK_REPLY" });

describe("name", () => {
	const naming = () => run(start(), { type: "SKIP" });

	it("skips Xolace+ for someone who already has it", () => {
		expect(run(naming(), { entitled: true, type: "KEEP_NAME" })).toMatchObject({
			plusOutcome: "entitled",
			step: "done",
		});
	});
});

describe("plus", () => {
	const atPlus = () =>
		run(start(), { type: "SKIP" }, { entitled: false, type: "KEEP_NAME" });

	it("completes the intake after a purchase", () => {
		expect(
			run(atPlus(), { outcome: "purchased", type: "PLUS_EXIT" })
		).toMatchObject({ plusOutcome: "purchased", step: "done" });
	});
});

describe("done", () => {
	it("goes back to the name when the save fails, keeping everything", () => {
		const done = run(
			answered(),
			{ type: "READ_FAILED" },
			NEXT,
			PICK_WORK,
			NEXT,
			NEXT,
			NEXT,
			{ entitled: true, type: "KEEP_NAME" }
		);
		expect(done.step).toBe("done");
		expect(run(done, { type: "COMPLETE_FAILED" })).toEqual({
			...done,
			step: "name",
		});
	});

	it("keeps a purchase as the outcome when Continue free follows a failed save", () => {
		expect(
			run(
				start(),
				{ type: "SKIP" },
				{ entitled: false, type: "KEEP_NAME" },
				{ outcome: "purchased", type: "PLUS_EXIT" },
				{ type: "COMPLETE_FAILED" },
				{ outcome: "dismissed", type: "PLUS_EXIT" }
			).plusOutcome
		).toBe("purchased");
	});
});

const CRISIS = {
	resources: [
		{
			label: "Ghana Emergency Line",
			priority: 3,
			source: "crisis_line",
			type: "phone",
			value: "112",
		},
	],
	route: "safety",
	safeguardLevel: "crisis",
} as const satisfies Reading;

const PICK_WORK: IntakeV2Action = {
	chip: { field: "weighingOn", value: "work" },
	type: "PICK",
};

const NEXT: IntakeV2Action = { type: "NEXT_CARD" };

const done = (reading: Reading): IntakeV2Action => ({
	reading,
	type: "READ_DONE",
});

describe("reading", () => {
	it("goes to safety with no chips on an elevated or crisis answer", () => {
		const safety = run(answered(), done(CRISIS));
		expect(safety).toMatchObject({
			heard: { weighingOn: [] },
			resources: CRISIS.resources,
			step: "safety",
		});
		expect(run(safety, PICK_WORK)).toEqual(safety);
	});
});

describe("going back", () => {
	const UNDERSTAND = {
		fields: { intent: { confidence: 0.8, value: "understand_feelings" } },
		route: "heard",
		safeguardLevel: "none",
	} as const satisfies Reading;
	const back: IntakeV2Action = { type: "BACK" };
	const SEND: IntakeV2Action = { type: "SEND" };
	const atAnswer = () =>
		run(answered(), done(UNDERSTAND), NEXT, PICK_WORK, back, back);

	it("gives the answer back to edit, and keeps every pick when it is sent unchanged", () => {
		expect(atAnswer()).toMatchObject({
			draft: "I can't name it",
			step: "type",
		});
		expect(run(atAnswer(), SEND)).toMatchObject({
			card: 0,
			heard: { intent: "understand_feelings", weighingOn: ["work"] },
			step: "heard",
		});
	});

	it("keeps picks made after a failed read, and tries the read again when there are none", () => {
		const unread = run(answered(), { type: "READ_FAILED" });
		expect(run(unread, NEXT, PICK_WORK, back, back, SEND)).toMatchObject({
			heard: { weighingOn: ["work"] },
			step: "heard",
		});
		expect(run(unread, back, SEND).step).toBe("interpret");
	});

	it("reads a changed answer afresh, dropping what the old one said", () => {
		expect(
			run(
				atAnswer(),
				{ text: "I miss my dad", type: "DRAFT_CHANGE" },
				{ type: "SEND" }
			)
		).toMatchObject({
			answer: "I miss my dad",
			heard: { weighingOn: [] },
			read: null,
			step: "interpret",
		});
	});

	it("never goes back into the cards once routed to support", () => {
		const naming = run(answered(), done(CRISIS), { type: "SAFETY_CONTINUE" });
		expect(run(naming, back)).toEqual(naming);
	});
});

describe("safety", () => {
	it("offers nothing on the safety path, even to someone who has Xolace+", () => {
		expect(
			run(
				answered(),
				done(CRISIS),
				{ type: "SAFETY_CONTINUE" },
				{ entitled: true, type: "KEEP_NAME" }
			)
		).toMatchObject({ plusOutcome: null, step: "done" });
	});
});

describe("the talk demo's safety exit", () => {
	const atPlus = () =>
		run(start(), { type: "SKIP" }, { entitled: false, type: "KEEP_NAME" });
	const exit: IntakeV2Action = { type: "PLUS_SAFETY_EXIT" };

	it("takes the save off the Xolace+ screen", () => {
		expect(run(atPlus(), exit)).toMatchObject({
			safetyRouted: true,
			step: "done",
		});
	});

	it("never goes back to Xolace+ when the save fails", () => {
		expect(run(atPlus(), exit, { type: "COMPLETE_FAILED" }).step).toBe("name");
	});

	it("keeps a purchase that went through while the verdict waited", () => {
		expect(
			run(atPlus(), { outcome: "purchased", type: "PLUS_SAFETY_EXIT" })
				.plusOutcome
		).toBe("purchased");
	});
});

describe("a late safety verdict", () => {
	const RESOURCES: SafetyResource[] = [
		{
			label: "Ghana Emergency Line",
			priority: 1,
			source: "crisis_line",
			type: "phone",
			value: "112",
		},
	];
	const late: IntakeV2Action = { resources: RESOURCES, type: "LATE_SAFETY" };
	const started: IntakeV2Action = { active: true, type: "STORE_CALL" };
	const ended: IntakeV2Action = { active: false, type: "STORE_CALL" };

	const fellBack = () =>
		run(
			start(),
			{ text: "Work's been a lot", type: "QUICK_REPLY" },
			{ type: "READ_FAILED" }
		);
	const naming = () => run(fellBack(), NEXT, NEXT, NEXT, NEXT);
	const atPlus = () => run(naming(), { entitled: false, type: "KEEP_NAME" });

	it("takes the person to support from wherever they got to", () => {
		for (const state of [
			fellBack(),
			naming(),
			atPlus(),
			run(fellBack(), { type: "BACK" }),
		]) {
			expect(run(state, late)).toMatchObject({
				heard: { weighingOn: [] },
				resources: RESOURCES,
				safetyRouted: true,
				step: "safety",
			});
		}
	});

	it("never interrupts a purchase", () => {
		const buying = run(atPlus(), started, late);
		expect(buying.step).toBe("plus");
		expect(buying.safetyRouted).toBe(false);
	});

	it("shows support once a purchase is cancelled", () => {
		expect(run(atPlus(), started, late, ended)).toMatchObject({
			resources: RESOURCES,
			safetyRouted: true,
			step: "safety",
		});
	});

	it("shows support after a purchase goes through, keeping the purchase", () => {
		const bought = run(
			atPlus(),
			started,
			late,
			{ outcome: "purchased", type: "PLUS_EXIT" },
			ended
		);
		expect(bought).toMatchObject({
			plusOutcome: "purchased",
			safetyRouted: true,
			step: "safety",
		});
		expect(run(bought, { type: "SAFETY_CONTINUE" })).toMatchObject({
			plusOutcome: "purchased",
			step: "done",
		});
	});

	it("holds through a save, and shows support if the save fails", () => {
		const saving = run(atPlus(), { outcome: "dismissed", type: "PLUS_EXIT" });
		const held = run(saving, late);
		expect(held.step).toBe("done");
		expect(run(held, { type: "COMPLETE_FAILED" })).toMatchObject({
			safetyRouted: true,
			step: "safety",
		});
	});

	it("doesn't go back to Xolace+ when a save fails after support", () => {
		const saving = run(atPlus(), late, { type: "SAFETY_CONTINUE" });
		expect(saving.step).toBe("done");
		expect(run(saving, { type: "COMPLETE_FAILED" }).step).toBe("name");
	});
});

describe("the first answer the Mirror offers back", () => {
	const said = (text: string) =>
		run(
			start(),
			{ type: "START_TYPING" },
			{ text, type: "DRAFT_CHANGE" },
			{
				type: "SEND",
			}
		);

	it("is nothing once the answer was routed to crisis support", () => {
		const routed = run(said("I can't do this anymore"), done(CRISIS));
		expect(routed.step).toBe("safety");
		expect(firstAnswerToOffer(routed)).toBe("");
	});

	it("is nothing when the verdict landed after the read's fallback", () => {
		const late = run(
			said("I can't do this anymore"),
			{ type: "READ_FAILED" },
			{ resources: CRISIS.resources, type: "LATE_SAFETY" }
		);
		expect(firstAnswerToOffer(late)).toBe("");
	});
});
