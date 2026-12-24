import { describe, expect, it } from "vitest";
import {
	type BlockPlanRow,
	bothPartiesDeleted,
	canDelete,
	canManualRest,
	isArchivedFor,
	isPairBlocked,
	planBlock,
	presenceDisclosed,
} from "./conversationGating";

type Reason = "declined" | "expired" | "blocked" | "xolacer_left";

describe("presenceDisclosed", () => {
	it("says nothing once the conversation is over", () => {
		expect(presenceDisclosed("resting")).toBe(false);
		expect(presenceDisclosed("closed")).toBe(false);
	});
});

describe("isPairBlocked", () => {
	const cases: {
		forward?: Reason | null;
		reverse?: Reason | null;
		expected: boolean;
		label: string;
	}[] = [
		{ expected: false, label: "neither direction was ever opened" },
		{
			expected: true,
			forward: "blocked",
			label: "forward pairing blocked",
		},
		{
			expected: true,
			label: "reverse pairing blocked",
			reverse: "blocked",
		},
		{
			expected: false,
			forward: "declined",
			label: "closed for a non-blocked reason",
			reverse: "expired",
		},
	];

	for (const c of cases) {
		it(`${c.label}: forward=${c.forward} reverse=${c.reverse} → ${c.expected}`, () => {
			expect(
				isPairBlocked(
					c.forward === undefined
						? undefined
						: { closedReason: c.forward ?? undefined },
					c.reverse === undefined
						? undefined
						: { closedReason: c.reverse ?? undefined }
				)
			).toBe(c.expected);
		});
	}
});

describe("planBlock", () => {
	interface Row {
		channel?: string;
		id: string;
		reason?: Reason;
	}
	const row = (r: Row | undefined): BlockPlanRow | undefined =>
		r === undefined
			? undefined
			: {
					_id: r.id as BlockPlanRow["_id"],
					closedReason: r.reason,
					streamChannelId: r.channel,
				};

	const cases: {
		forward?: Row;
		reverse?: Row;
		noop: boolean;
		freeze: string[];
		close: string[];
		label: string;
	}[] = [
		{
			close: ["f", "r"],
			forward: { channel: "ch_f", id: "f" },
			freeze: ["ch_f", "ch_r"],
			label: "both rows open",
			noop: false,
			reverse: { channel: "ch_r", id: "r" },
		},
		{
			close: ["f", "r"],
			forward: { channel: "ch_f", id: "f" },
			freeze: ["ch_f"],
			label: "sibling requested, no channel",
			noop: false,
			reverse: { id: "r" },
		},
		{
			close: ["f", "r"],
			forward: { channel: "ch_f", id: "f" },
			freeze: ["ch_f", "ch_r"],
			label: "sibling closed for another reason is overwritten",
			noop: false,
			reverse: { channel: "ch_r", id: "r", reason: "declined" },
		},
		{
			close: ["f"],
			forward: { channel: "ch_f", id: "f" },
			freeze: ["ch_f"],
			label: "only one row present",
			noop: false,
		},
		{
			close: ["f"],
			forward: { id: "f" },
			freeze: [],
			label: "only one row, requested",
			noop: false,
		},
		{
			close: [],
			forward: { channel: "ch_f", id: "f", reason: "blocked" },
			freeze: [],
			label: "already blocked on the forward row",
			noop: true,
			reverse: { channel: "ch_r", id: "r" },
		},
		{
			close: [],
			forward: { channel: "ch_f", id: "f" },
			freeze: [],
			label: "already blocked on the reverse row",
			noop: true,
			reverse: { channel: "ch_r", id: "r", reason: "blocked" },
		},
	];

	for (const c of cases) {
		it(`${c.label} → noop=${c.noop} freeze=[${c.freeze}] close=[${c.close}]`, () => {
			const plan = planBlock({
				forward: row(c.forward),
				reverse: row(c.reverse),
			});
			expect(plan.noop).toBe(c.noop);
			expect(plan.channelsToFreeze).toEqual(c.freeze);
			expect(plan.rowsToClose).toEqual(c.close as never[]);
		});
	}
});

describe("isArchivedFor", () => {
	const REQUESTED = 1_000_000;
	const ARCHIVED = REQUESTED + 1000;

	it("hides the row for the side that archived it, and only that side", () => {
		const row = { archivedByUserAt: ARCHIVED, requestedAt: REQUESTED };
		expect(isArchivedFor(row, "user", ARCHIVED + 1)).toBe(true);
		expect(isArchivedFor(row, "xolacer", ARCHIVED + 1)).toBe(false);
	});

	const activity = [
		{ field: "lastMessageAt", label: "a new message" },
	] as const;

	for (const { field, label } of activity) {
		it(`${label} after the stamp brings the row back`, () => {
			expect(
				isArchivedFor(
					{
						archivedByUserAt: ARCHIVED,
						requestedAt: REQUESTED,
						[field]: ARCHIVED + 1,
					},
					"user",
					ARCHIVED + 2
				)
			).toBe(false);
		});
	}
});

describe("canManualRest", () => {
	it("never lets a seeker rest one", () => {
		expect(canManualRest({ status: "open" }, "user")).toBe(false);
	});
});

describe("canDelete", () => {
	it("never deletes a blocked, xolacer-left or still-live conversation", () => {
		expect(canDelete({ closedReason: "blocked", status: "closed" })).toBe(
			false
		);
		expect(canDelete({ closedReason: "xolacer_left", status: "closed" })).toBe(
			false
		);
		expect(canDelete({ closedReason: undefined, status: "open" })).toBe(false);
	});
});

describe("bothPartiesDeleted", () => {
	it("purges only once both sides are done", () => {
		expect(
			bothPartiesDeleted({ deletedByUser: true, deletedByXolacer: true })
		).toBe(true);
	});

	it("keeps the row while either side still holds a copy", () => {
		expect(bothPartiesDeleted({ deletedByUser: true })).toBe(false);
		expect(bothPartiesDeleted({ deletedByXolacer: true })).toBe(false);
		expect(bothPartiesDeleted({})).toBe(false);
		expect(
			bothPartiesDeleted({ deletedByUser: true, deletedByXolacer: false })
		).toBe(false);
	});
});
