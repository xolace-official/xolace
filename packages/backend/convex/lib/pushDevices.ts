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

/** What Expo says of a token whose app is gone from the phone. */
const GONE = "DeviceNotRegistered";
/** What Expo says when one phone gets too many at once, which says nothing about the phone. */
const TOO_MANY = "MessageRateExceeded";

/**
 * Dead: Expo said that the app is gone (`failed`), or, on a row from before component 0.4, it
 * refused five times in a row (`unable_to_deliver`). Any other `failed` is about what was sent, and
 * the other states are mid-send or unsure. One from before it last registered is about the app they
 * had then.
 */
export function classifyPushDevice(args: {
	/** The newest push to it. */
	latest?: {
		_creationTime: number;
		errorMessage?: string;
		state: PushNotificationState;
	};
	lastRegisteredAt: number;
	now: number;
}): PushDeviceVerdict {
	const { _creationTime = 0, errorMessage, state } = args.latest ?? {};
	const gone =
		state === "failed"
			? errorMessage?.startsWith(GONE)
			: state === "unable_to_deliver" && !errorMessage?.startsWith(TOO_MANY);
	if (gone && _creationTime >= args.lastRegisteredAt) {
		return "dead";
	}
	if (args.now - args.lastRegisteredAt > PUSH_DEVICE_MAX_AGE_MS) {
		return "expired";
	}
	return "keep";
}

/**
 * How long a push can still be on its way: the component tries a send five times, each with 30
 * seconds for Expo to answer. Well past that, one still `in_progress` was being sent as component
 * 0.4 was deployed, and nothing will finish it.
 */
export const PUSH_HISTORY_PRUNE_GRACE_MS = 15 * 60 * 1000;

/** How long a finished row has to sit before it is deleted. */
export const PUSH_SEND_SETTLE_MS = 60 * 1000;

export interface PushHistoryRow {
	_creationTime: number;
	state: PushNotificationState;
}

/**
 * How long a history in a given state has to sit *unchanged* before it is deleted. A state absent
 * from here is still waiting to be sent, and deleting its row would lose that push.
 */
const PUSH_STATE_QUIET_MS: Partial<Record<PushNotificationState, number>> = {
	delivered: PUSH_SEND_SETTLE_MS,
	failed: PUSH_SEND_SETTLE_MS,
	in_progress: PUSH_HISTORY_PRUNE_GRACE_MS,
	maybe_delivered: PUSH_HISTORY_PRUNE_GRACE_MS,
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
 * The component's delete is all-or-nothing for the device, so one row anywhere in the window that
 * is still to be sent vetoes it: deleted, that push would never go out.
 *
 * The quiet window is measured from *our previous observation*, not from `_creationTime`, which is
 * when a row was queued: one that waited behind a backlog is sent long after.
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
