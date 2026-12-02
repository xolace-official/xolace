/**
 * The day a daily quote belongs to: its UTC date, `YYYY-MM-DD`. Every reader
 * of today's quotes (the app's `getToday`, the widget snapshot) keys on this,
 * so they agree on which quote is today's.
 */
export function quoteDay(at: number = Date.now()): string {
	return new Date(at).toISOString().slice(0, "YYYY-MM-DD".length);
}
