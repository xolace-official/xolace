export interface PushDeviceRow<TId extends string> {
	_id: TId;
	emotionalProfileId: string;
}

export interface PushDeviceReconciliation<TId extends string> {
	deleteIds: TId[];
	keepId: TId | null;
}

export function reconcilePushDevice<TId extends string>(
	rowsForToken: PushDeviceRow<TId>[],
	emotionalProfileId: string
): PushDeviceReconciliation<TId> {
	let keepId: TId | null = null;
	const deleteIds: TId[] = [];

	for (const row of rowsForToken) {
		if (row.emotionalProfileId === emotionalProfileId && keepId === null) {
			keepId = row._id;
		} else {
			deleteIds.push(row._id);
		}
	}

	return { deleteIds, keepId };
}

/**
 * The push component's per-notification delivery states, newest-first as
 * `getNotificationsForUser` returns them.
 */
export type PushNotificationState =
	| "awaiting_delivery"
	| "in_progress"
	| "delivered"
	| "needs_retry"
	| "failed"
	| "maybe_delivered"
	| "unable_to_deliver";

export const PUSH_DEVICE_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

export type PushDeviceVerdict = "keep" | "dead" | "expired";

/**
 * `unable_to_deliver` alone means dead — it is five consecutive Expo
 * rejections, not one failure, and every other state is either mid-retry or
 * the watchdog's ambiguous bucket.
 */
export function classifyPushDevice(args: {
	latestStates: PushNotificationState[];
	lastRegisteredAt: number;
	now: number;
}): PushDeviceVerdict {
	if (args.latestStates[0] === "unable_to_deliver") {
		return "dead";
	}
	if (args.now - args.lastRegisteredAt > PUSH_DEVICE_MAX_AGE_MS) {
		return "expired";
	}
	return "keep";
}

/**
 * Grace period before a `maybe_delivered` row counts as settled.
 *
 * That state is where the component's 10-second watchdog parks a send whose
 * action has not reported back yet, and the action *can* still come back
 * afterwards and patch the row — from a scheduled action, so no transaction
 * covers the gap. Sized to outlast an action rather than a mutation.
 */
export const PUSH_HISTORY_PRUNE_GRACE_MS = 15 * 60 * 1000;

/**
 * How long a genuinely finished row has to sit before it is safe to delete.
 *
 * `markNotificationState` cancels the watchdog in the same transaction that
 * writes the final state, but cancelling a job that already started is a no-op
 * — so a just-delivered row can still be the target of a watchdog mutation
 * already in flight. That job is scheduled 10s after the send; a minute clears
 * it with room to spare.
 */
export const PUSH_SEND_SETTLE_MS = 60 * 1000;

export interface PushHistoryRow {
	_creationTime: number;
	state: PushNotificationState;
}

/**
 * How long a history in a given state has to sit *unchanged* before it is safe
 * to delete. A state absent from here can still be written by something we do
 * not control and is never prunable at any age.
 *
 * Only references that escape the transaction system can be hurt by a delete:
 * a scheduled *action* holding notification ids in its args. That is
 * `in_progress` (a sender is running right now). Everything the coordinator
 * mutation touches — `awaiting_delivery`, `needs_retry` — is safe from that
 * angle, because Convex serializes it against our delete either way.
 *
 * `failed` never persists (it is the argument written as `needs_retry`) and is
 * refused so a component version that does store it cannot quietly become
 * prunable.
 */
const PUSH_STATE_QUIET_MS: Partial<Record<PushNotificationState, number>> = {
	delivered: PUSH_SEND_SETTLE_MS,
	maybe_delivered: PUSH_HISTORY_PRUNE_GRACE_MS,
	// Written by the coordinator mutation, but a watchdog from the batch that
	// failed it can still be pending and patch it back to `maybe_delivered`.
	unable_to_deliver: PUSH_SEND_SETTLE_MS,
};

export interface PushHistoryWatch {
	fingerprint: string;
	since: number;
}

export interface PushHistoryPruneDecision {
	prune: boolean;
	watch: PushHistoryWatch | undefined;
}

function fingerprintPushHistory(rows: PushHistoryRow[]): string {
	return rows.map((row) => `${row._creationTime}:${row.state}`).join("|");
}

/**
 * The component's delete is all-or-nothing for the device, so one unfinished row
 * anywhere in the window vetoes it: deleting a row a sender or the 10-second
 * watchdog still holds makes its state patch hit a missing document and throw,
 * taking the bookkeeping for up to 99 other users in the same batch down with
 * it.
 *
 * The quiet window is measured from *our previous observation*, not from
 * `_creationTime`. `_creationTime` is when a row was queued, and the write we
 * are racing is scheduled off the send: a row that waited behind a backlog, or
 * came back through `needs_retry`, enters `delivered` already older than the
 * settle window, so an age gate on it lets the delete through while that send's
 * watchdog is still pending. An unchanged fingerprint across the window is the
 * only evidence available here that nothing is still writing — the component
 * stores no per-state timestamp.
 */
export function decidePushHistoryPrune(args: {
	rows: PushHistoryRow[];
	watch: PushHistoryWatch | undefined;
	now: number;
}): PushHistoryPruneDecision {
	const { rows, watch, now } = args;
	if (rows.length === 0) {
		return { prune: false, watch: undefined };
	}

	let quietFor = 0;
	for (const row of rows) {
		const required = PUSH_STATE_QUIET_MS[row.state];
		if (required === undefined) {
			return { prune: false, watch: undefined };
		}
		quietFor = Math.max(quietFor, required);
	}

	const fingerprint = fingerprintPushHistory(rows);
	if (watch?.fingerprint !== fingerprint) {
		return { prune: false, watch: { fingerprint, since: now } };
	}
	return { prune: now - watch.since >= quietFor, watch };
}
