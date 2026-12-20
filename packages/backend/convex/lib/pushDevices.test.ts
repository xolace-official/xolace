import { describe, expect, it } from "vitest";
import {
	classifyPushDevice,
	decidePushHistoryPrune,
	PUSH_DEVICE_MAX_AGE_MS,
	PUSH_HISTORY_PRUNE_GRACE_MS,
	PUSH_SEND_SETTLE_MS,
	type PushHistoryRow,
	reconcilePushDevice,
} from "./pushDevices";

const PROFILE = "profile_a";
const OTHER = "profile_b";

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

describe("reconcilePushDevice", () => {
	it("reuses this profile's existing row", () => {
		expect(
			reconcilePushDevice([{ _id: "d1", emotionalProfileId: PROFILE }], PROFILE)
		).toEqual({ deleteIds: [], keepId: "d1" });
	});

	it("takes ownership of a token held by another profile", () => {
		expect(
			reconcilePushDevice([{ _id: "d1", emotionalProfileId: OTHER }], PROFILE)
		).toEqual({ deleteIds: ["d1"], keepId: null });
	});

	it("keeps this profile's row while evicting a foreign holder", () => {
		expect(
			reconcilePushDevice(
				[
					{ _id: "d1", emotionalProfileId: OTHER },
					{ _id: "d2", emotionalProfileId: PROFILE },
				],
				PROFILE
			)
		).toEqual({ deleteIds: ["d1"], keepId: "d2" });
	});

	it("keeps one row and deletes duplicates under the same profile", () => {
		expect(
			reconcilePushDevice(
				[
					{ _id: "d1", emotionalProfileId: PROFILE },
					{ _id: "d2", emotionalProfileId: PROFILE },
				],
				PROFILE
			)
		).toEqual({ deleteIds: ["d2"], keepId: "d1" });
	});
});

describe("classifyPushDevice", () => {
	const recent = { lastRegisteredAt: NOW - 7 * DAY, now: NOW };

	it("keeps a dormant device with no delivery history", () => {
		expect(classifyPushDevice({ latestStates: [], ...recent })).toBe("keep");
	});

	it("reaps a device whose newest notification could not be delivered", () => {
		expect(
			classifyPushDevice({ latestStates: ["unable_to_deliver"], ...recent })
		).toBe("dead");
	});

	it.each([
		"awaiting_delivery",
		"in_progress",
		"needs_retry",
		"failed",
		"maybe_delivered",
		"delivered",
	] as const)("keeps a device whose newest notification is %s", (state) => {
		expect(classifyPushDevice({ latestStates: [state], ...recent })).toBe(
			"keep"
		);
	});

	it("ignores an older failure once something newer was delivered", () => {
		expect(
			classifyPushDevice({
				latestStates: ["delivered", "unable_to_deliver"],
				...recent,
			})
		).toBe("keep");
	});

	it("reaps an orphan with a stale clock and no history", () => {
		expect(
			classifyPushDevice({
				lastRegisteredAt: NOW - PUSH_DEVICE_MAX_AGE_MS - 1,
				latestStates: [],
				now: NOW,
			})
		).toBe("expired");
	});
});

describe("decidePushHistoryPrune", () => {
	const queued = NOW - DAY;

	const decideAfter = (rows: PushHistoryRow[], since: number, now: number) =>
		decidePushHistoryPrune({
			now,
			rows,
			watch: decidePushHistoryPrune({ now: since, rows, watch: undefined })
				.watch,
		});

	it("stamps a finished history instead of pruning it on first sight", () => {
		const rows: PushHistoryRow[] = [
			{ _creationTime: queued, state: "delivered" },
		];
		expect(
			decidePushHistoryPrune({ now: NOW, rows, watch: undefined })
		).toEqual({
			prune: false,
			watch: { fingerprint: `${queued}:delivered`, since: NOW },
		});
	});

	it("prunes a finished history that has not moved since the settle window", () => {
		const rows: PushHistoryRow[] = [
			{ _creationTime: queued, state: "delivered" },
			{ _creationTime: queued - DAY, state: "unable_to_deliver" },
		];
		expect(decideAfter(rows, NOW - PUSH_SEND_SETTLE_MS, NOW).prune).toBe(true);
	});

	it.each([
		"awaiting_delivery",
		"in_progress",
		"needs_retry",
		"failed",
	] as const)("refuses while a row is %s, and forgets the watch", (state) => {
		const rows: PushHistoryRow[] = [{ _creationTime: queued, state }];
		expect(decideAfter(rows, NOW - 30 * DAY, NOW)).toEqual({
			prune: false,
			watch: undefined,
		});
	});

	it("refuses when an older row is still mid-retry", () => {
		const rows: PushHistoryRow[] = [
			{ _creationTime: queued, state: "delivered" },
			{ _creationTime: queued - DAY, state: "needs_retry" },
		];
		expect(decideAfter(rows, NOW - 30 * DAY, NOW).prune).toBe(false);
	});

	it("holds a maybe_delivered row to the longer grace", () => {
		const rows: PushHistoryRow[] = [
			{ _creationTime: queued, state: "delivered" },
			{ _creationTime: queued - DAY, state: "maybe_delivered" },
		];
		expect(decideAfter(rows, NOW - PUSH_SEND_SETTLE_MS, NOW).prune).toBe(false);
		expect(
			decideAfter(rows, NOW - PUSH_HISTORY_PRUNE_GRACE_MS, NOW).prune
		).toBe(true);
	});

	it("prunes a history whose newest row was queued moments ago", () => {
		const rows: PushHistoryRow[] = [
			{ _creationTime: NOW - 1000, state: "delivered" },
		];
		expect(decideAfter(rows, NOW - PUSH_SEND_SETTLE_MS, NOW).prune).toBe(true);
	});

	it("refuses a long-queued row that only just reached delivered", () => {
		const stale: PushHistoryRow[] = [
			{ _creationTime: NOW - DAY, state: "in_progress" },
		];
		const { watch } = decidePushHistoryPrune({
			now: NOW - DAY + 1000,
			rows: stale,
			watch: undefined,
		});
		expect(
			decidePushHistoryPrune({
				now: NOW,
				rows: [{ _creationTime: NOW - DAY, state: "delivered" }],
				watch,
			}).prune
		).toBe(false);
	});

	it("restarts the window when a new notification appears", () => {
		const before: PushHistoryRow[] = [
			{ _creationTime: queued, state: "delivered" },
		];
		const { watch } = decidePushHistoryPrune({
			now: NOW - PUSH_SEND_SETTLE_MS,
			rows: before,
			watch: undefined,
		});
		expect(
			decidePushHistoryPrune({
				now: NOW,
				rows: [{ _creationTime: NOW - 500, state: "delivered" }, ...before],
				watch,
			}).prune
		).toBe(false);
	});

	it("restarts the window when the watchdog rewrites a row", () => {
		const before: PushHistoryRow[] = [
			{ _creationTime: queued, state: "delivered" },
		];
		const { watch } = decidePushHistoryPrune({
			now: NOW - PUSH_HISTORY_PRUNE_GRACE_MS,
			rows: before,
			watch: undefined,
		});
		const after: PushHistoryRow[] = [
			{ _creationTime: queued, state: "maybe_delivered" },
		];
		expect(decidePushHistoryPrune({ now: NOW, rows: after, watch })).toEqual({
			prune: false,
			watch: { fingerprint: `${queued}:maybe_delivered`, since: NOW },
		});
	});
});
