import { describe, expect, it } from "vitest";
import {
	classifyPushDevice,
	decidePushHistoryPrune,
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

	it.each([
		"awaiting_delivery",
		"in_progress",
		"needs_retry",
		"failed",
		"maybe_delivered",
		"delivered",
	] as const)("keeps a device whose newest notification is %s", (state) => {
		expect(
			classifyPushDevice({ latest: { _creationTime: NOW, state }, ...recent })
		).toBe("keep");
	});

	it.each([
		["failed", "DeviceNotRegistered: The recipient isn't registered.", "dead"],
		["failed", "MessageTooBig: Too big.", "keep"],
		["unable_to_deliver", undefined, "dead"],
		["unable_to_deliver", "MessageRateExceeded: Slow down.", "keep"],
	] as const)("on %s with %s: %s", (state, errorMessage, verdict) => {
		expect(
			classifyPushDevice({
				latest: { _creationTime: NOW, errorMessage, state },
				...recent,
			})
		).toBe(verdict);
	});

	it.each(["failed", "unable_to_deliver"] as const)(
		"keeps a device that registered again after a push to it was %s",
		(state) => {
			const latest = {
				_creationTime: recent.lastRegisteredAt - 1,
				errorMessage: "DeviceNotRegistered: The recipient isn't registered.",
				state,
			};
			expect(classifyPushDevice({ latest, ...recent })).toBe("keep");
		}
	);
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

	it.each(["awaiting_delivery", "needs_retry"] as const)(
		"refuses while a row is %s, and forgets the watch",
		(state) => {
			const rows: PushHistoryRow[] = [{ _creationTime: queued, state }];
			expect(decideAfter(rows, NOW - 30 * DAY, NOW)).toEqual({
				prune: false,
				watch: undefined,
			});
		}
	);

	it("refuses when an older row is still mid-retry", () => {
		const rows: PushHistoryRow[] = [
			{ _creationTime: queued, state: "delivered" },
			{ _creationTime: queued - DAY, state: "needs_retry" },
		];
		expect(decideAfter(rows, NOW - 30 * DAY, NOW).prune).toBe(false);
	});

	it("clears what Expo refused, which nothing sends again", () => {
		const rows: PushHistoryRow[] = [{ _creationTime: queued, state: "failed" }];
		expect(decideAfter(rows, NOW - PUSH_SEND_SETTLE_MS, NOW).prune).toBe(true);
	});

	it.each(["maybe_delivered", "in_progress"] as const)(
		"holds a row that is %s to the longer grace",
		(state) => {
			const rows: PushHistoryRow[] = [
				{ _creationTime: queued, state: "delivered" },
				{ _creationTime: queued - DAY, state },
			];
			expect(decideAfter(rows, NOW - PUSH_SEND_SETTLE_MS, NOW).prune).toBe(
				false
			);
			expect(
				decideAfter(rows, NOW - PUSH_HISTORY_PRUNE_GRACE_MS, NOW).prune
			).toBe(true);
		}
	);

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

	it("restarts the window when a row changes", () => {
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
