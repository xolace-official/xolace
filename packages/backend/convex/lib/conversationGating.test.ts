import { describe, expect, it } from "vitest";
import {
	type BlockPlanRow,
	bothPartiesDeleted,
	canDelete,
	canManualRest,
	canRate,
	DECLINE_COOLDOWN_MS,
	declineCooldownUntil,
	hasRequestExpired,
	isArchivedFor,
	isAtOpenCap,
	isPairBlocked,
	MIN_MESSAGES_TO_RATE,
	planBlock,
	presenceDisclosed,
	REQUEST_EXPIRY_MS,
} from "./conversationGating";

type Reason = "declined" | "expired" | "blocked" | "xolacer_left";

describe("presenceDisclosed", () => {
	it("says nothing once the conversation is over", () => {
		expect(presenceDisclosed("resting")).toBe(false);
		expect(presenceDisclosed("closed")).toBe(false);
	});
});

describe("hasRequestExpired", () => {
	const HOUR = 60 * 60 * 1000;
	const REQUESTED = 1_000_000;

	const cases: { elapsed: number; expected: boolean; label: string }[] = [
		{
			elapsed: REQUEST_EXPIRY_MS,
			expected: true,
			label: "exactly at the span",
		},
	];

	for (const c of cases) {
		it(`${c.label} → ${c.expected}`, () => {
			expect(hasRequestExpired(REQUESTED, REQUESTED + c.elapsed)).toBe(
				c.expected
			);
		});
	}

	it("never expires a request stamped in the future", () => {
		expect(hasRequestExpired(REQUESTED, REQUESTED - HOUR)).toBe(false);
	});
});

describe("declineCooldownUntil", () => {
	const DECLINED = 1_000_000;
	const OPEN_AGAIN = DECLINED + DECLINE_COOLDOWN_MS;

	const cases: {
		status?: "requested" | "open" | "resting" | "closed";
		reason?: Reason;
		declinedAt?: number;
		now: number;
		expected?: number;
		label: string;
	}[] = [
		{
			declinedAt: DECLINED,
			expected: OPEN_AGAIN,
			label: "declined an hour ago",
			now: DECLINED + 3_600_000,
			reason: "declined",
			status: "closed",
		},
		{
			declinedAt: DECLINED,
			expected: OPEN_AGAIN,
			label: "one tick before the window closes",
			now: OPEN_AGAIN - 1,
			reason: "declined",
			status: "closed",
		},
		{
			declinedAt: DECLINED,
			label: "exactly at the boundary",
			now: OPEN_AGAIN,
			reason: "declined",
			status: "closed",
		},
		{
			declinedAt: DECLINED,
			label: "expired rather than declined",
			now: DECLINED + 1,
			reason: "expired",
			status: "closed",
		},
		{
			declinedAt: DECLINED,
			label: "blocked",
			now: DECLINED + 1,
			reason: "blocked",
			status: "closed",
		},
		{
			label: "declined with no stamp (grandfathered)",
			now: DECLINED + 1,
			reason: "declined",
			status: "closed",
		},
		{
			declinedAt: DECLINED,
			label: "re-requested, stamp still on the row",
			now: DECLINED + 1,
			status: "requested",
		},
	];

	for (const c of cases) {
		it(`${c.label} → ${c.expected ?? "may ask now"}`, () => {
			expect(
				declineCooldownUntil(
					c.status === undefined
						? null
						: {
								closedReason: c.reason,
								declinedAt: c.declinedAt,
								status: c.status,
							},
					c.now
				)
			).toBe(c.expected as number);
		});
	}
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

describe("isAtOpenCap", () => {
	const SEEKER_CAP = 3;

	const cases: { open: number; cap: number; expected: boolean }[] = [
		{ cap: SEEKER_CAP, expected: false, open: 2 },
		{ cap: SEEKER_CAP, expected: true, open: 3 },
		{ cap: SEEKER_CAP, expected: true, open: 5 },
	];

	for (const c of cases) {
		it(`open=${c.open} cap=${c.cap} → ${c.expected}`, () => {
			expect(isAtOpenCap(c.open, c.cap)).toBe(c.expected);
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

describe("canRate", () => {
	const ACCEPTED = 1000;
	const AFTER = 2000;
	const ENOUGH = MIN_MESSAGES_TO_RATE;

	const cases: {
		role: "user" | "xolacer";
		reason?: "declined" | "expired" | "blocked" | "xolacer_left";
		acceptedAt?: number;
		lastMessageAt?: number;
		messageCount?: number;
		expected: boolean;
		label?: string;
	}[] = [
		{
			acceptedAt: ACCEPTED,
			expected: true,
			lastMessageAt: AFTER,
			messageCount: ENOUGH,
			role: "user",
		},
		{
			acceptedAt: ACCEPTED,
			expected: true,
			lastMessageAt: AFTER,
			messageCount: ENOUGH,
			reason: "xolacer_left",
			role: "user",
		},
		{
			acceptedAt: ACCEPTED,
			expected: false,
			lastMessageAt: AFTER,
			messageCount: ENOUGH,
			role: "xolacer",
		},
		{
			acceptedAt: ACCEPTED,
			expected: false,
			lastMessageAt: ACCEPTED,
			messageCount: ENOUGH,
			role: "user",
		},
		{
			acceptedAt: ACCEPTED,
			expected: false,
			lastMessageAt: AFTER,
			messageCount: ENOUGH - 1,
			role: "user",
		},
		{
			acceptedAt: ACCEPTED,
			expected: false,
			lastMessageAt: AFTER,
			role: "user",
		},
		{
			acceptedAt: ACCEPTED,
			expected: false,
			label: "safety",
			lastMessageAt: AFTER,
			messageCount: ENOUGH,
			reason: "blocked",
			role: "user",
		},
	];

	for (const c of cases) {
		const name = `${c.label ? `${c.label}: ` : ""}role=${c.role} closedReason=${c.reason} accepted=${c.acceptedAt} last=${c.lastMessageAt} messages=${c.messageCount} → ${c.expected}`;
		it(name, () => {
			expect(
				canRate(
					{
						acceptedAt: c.acceptedAt,
						closedReason: c.reason,
						lastMessageAt: c.lastMessageAt,
						messageCount: c.messageCount,
					},
					c.role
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

	it("brings the row back when it is re-requested after the stamp", () => {
		expect(
			isArchivedFor(
				{ archivedByUserAt: ARCHIVED, requestedAt: ARCHIVED + 1 },
				"user",
				ARCHIVED + 2
			)
		).toBe(false);
	});
});

describe("canManualRest", () => {
	it("lets a xolacer rest an open conversation", () => {
		expect(canManualRest({ status: "open" }, "xolacer")).toBe(true);
	});

	it("never lets a seeker rest one", () => {
		expect(canManualRest({ status: "open" }, "user")).toBe(false);
	});
});

describe("canDelete", () => {
	it("deletes a closed conversation that was declined or expired", () => {
		expect(canDelete({ closedReason: "declined", status: "closed" })).toBe(
			true
		);
		expect(canDelete({ closedReason: "expired", status: "closed" })).toBe(true);
	});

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
