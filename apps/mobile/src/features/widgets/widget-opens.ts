import { useEffect } from "react";

/**
 * Opens from a widget (#958). Every widget link carries `from=widget`
 * (`widgetLink`), and every link into the app passes `+native-intent`, cold
 * start or warm, iOS or Android, before the router or auth is ready. It notes
 * the open here; the signed-in host (`WidgetSyncHost`) reports it to the
 * server, which awards the one-off for opening Xolace from a widget.
 *
 * One pending flag, not a queue: the award is earned once, so several opens
 * before the report lands are one report. It stays pending until a report
 * succeeds, so an open that came before sign-in, or a report that failed, is
 * sent again the next time the host mounts or a widget opens the app.
 */

const FROM_WIDGET = /[?&]from=widget(?=[&#]|$)/;

let pending = false;
/** Counts widget opens noted, so a late report knows whether newer ones came. */
let noted = 0;
const listeners = new Set<() => void>();

/** Does this incoming link come from a widget? */
const isWidgetOpen = (path: string) => FROM_WIDGET.test(path);

/** Called with every incoming link (`+native-intent`); notes widget opens. */
export function noteWidgetOpen(path: string) {
	if (!isWidgetOpen(path)) {
		return;
	}
	pending = true;
	noted += 1;
	for (const listener of listeners) {
		listener();
	}
}

/**
 * While mounted (signed in), reports each noted widget open with `record`,
 * one report at a time.
 */
export function useRecordWidgetOpens(
	record: (args: { event: "opened" }) => Promise<unknown>
) {
	// biome-ignore lint/plugin/no-unreasoned-effect: flushes recorded widget opens to Convex on mount and whenever a new open is noted.
	useEffect(() => {
		let live = true;
		let inFlight = false;
		const flush = () => {
			if (!pending || inFlight) {
				return;
			}
			inFlight = true;
			const sent = noted;
			record({ event: "opened" })
				.then(() => {
					// Opens noted while it was in flight are this account's and
					// covered too, but once the host has unmounted (signed out) a
					// newer one may be the next account's: leave that pending.
					if (live || noted === sent) {
						pending = false;
					}
				})
				.catch(() => undefined)
				.finally(() => {
					inFlight = false;
				});
		};
		flush();
		const listener = () => live && flush();
		listeners.add(listener);
		return () => {
			live = false;
			listeners.delete(listener);
		};
	}, [record]);
}

/** Tests only: forget a noted open. */
export function resetWidgetOpensForTest() {
	pending = false;
	noted = 0;
	listeners.clear();
}
