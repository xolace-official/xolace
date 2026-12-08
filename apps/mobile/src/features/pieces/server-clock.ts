/**
 * The phone's clock against Xolace's (#1009). Generate sends the tap time so
 * the server can refuse one that arrives over a minute late; a phone whose
 * own clock runs slow would otherwise have every tap refused. The offset is
 * measured over one round trip to the server each time the app comes to the
 * front, asked again while a trip can't tell.
 */

/** A round trip slower than this can't say where the server's clock is. */
export const CLOCK_MAX_ROUND_TRIP_MS = 5000;

/**
 * How far the server's clock is ahead of the phone's, taking the server's
 * answer as given halfway through the round trip; null when the trip was
 * too slow to tell (a call queued offline and sent on reconnect).
 */
export function serverOffset({
	sentAt,
	receivedAt,
	serverNow,
}: {
	sentAt: number;
	receivedAt: number;
	serverNow: number;
}): number | null {
	const trip = receivedAt - sentAt;
	if (trip < 0 || trip > CLOCK_MAX_ROUND_TRIP_MS) {
		return null;
	}
	return Math.round(serverNow - (sentAt + trip / 2));
}

const CLOCK_RETRY_MS = 5000;
const CLOCK_RETRY_MAX_MS = 60_000;

/**
 * How long to wait before asking again, after `failed` trips in a row that
 * couldn't tell or didn't come back: 5 s, doubling up to a minute.
 */
export const clockRetryIn = (failed: number): number =>
	Math.min(CLOCK_RETRY_MS * 2 ** failed, CLOCK_RETRY_MAX_MS);

/**
 * The tap time on the server's clock, or none while the offset isn't known:
 * the server then never calls the tap stale, as for an older app.
 */
export const tapTime = (
	now: number,
	offset: number | null
): number | undefined => (offset === null ? undefined : now + offset);
