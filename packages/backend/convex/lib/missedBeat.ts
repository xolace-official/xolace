const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const HELD_RETRY_MS = HOUR;
export const HELD_RETRIES = 24;

export function missedPushAt(at: number, hourUtc?: number): number {
	const tomorrow = at + DAY;
	if (hourUtc === undefined) {
		return tomorrow;
	}
	const t = new Date(tomorrow).setUTCHours(hourUtc, 0, 0, 0);
	if (t - tomorrow > 12 * HOUR) {
		return t - DAY;
	}
	return tomorrow - t > 12 * HOUR ? t + DAY : t;
}
