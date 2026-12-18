export function startOfDay(date: Date): Date {
	const copy = new Date(date);
	copy.setHours(0, 0, 0, 0);
	return copy;
}

/**
 * The device's calendar day as "YYYY-MM-DD", the shape Convex's `today`
 * args take. Built from the date's own fields: `toLocaleDateString("en-CA")`
 * gives "12/2/2026" on some devices, and the server rejects that day.
 */
export function localDay(now = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function normalizeWeekStart(weekStartsOn: number): number {
	if (!Number.isFinite(weekStartsOn)) {
		return 0;
	}
	return ((Math.trunc(weekStartsOn) % 7) + 7) % 7;
}
