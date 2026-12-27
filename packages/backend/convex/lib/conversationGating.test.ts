import { describe, expect, it } from "vitest";
import {
	bothPartiesDeleted,
	canDelete,
	canManualRest,
	isArchivedFor,
	isPairBlocked,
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
