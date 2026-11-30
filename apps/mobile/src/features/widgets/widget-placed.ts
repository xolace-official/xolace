import { useEffect } from "react";
import { AppState } from "react-native";

/**
 * Placing a widget (#959). The device knows whether a Xolace widget is on a
 * home or lock screen (`@/modules/widget-info`); the signed-in host asks it
 * when it mounts and each time the app comes back to the foreground, and
 * reports the first "yes" to the server, which awards the one-off for placing
 * a widget. A report that lands ends the asking for the rest of the process:
 * the award is earned once, and the server ignores repeats anyway. A failed
 * report or a device that can't answer just waits for the next foreground.
 */

let reported = false;
let checking = false;

/**
 * While mounted (signed in), asks `isPlaced` on mount and on every return to
 * the foreground, and reports a placed widget once with `record`.
 */
export function useRecordWidgetPlaced(
	record: (args: { event: "placed" }) => Promise<unknown>,
	isPlaced: () => Promise<boolean>
) {
	useEffect(() => {
		let live = true;
		const check = () => {
			if (reported || checking) {
				return;
			}
			checking = true;
			isPlaced()
				.then((placed) => {
					if (!(placed && live)) {
						return;
					}
					return record({ event: "placed" }).then(() => {
						reported = true;
					});
				})
				.catch(() => undefined)
				.finally(() => {
					checking = false;
				});
		};
		check();
		const subscription = AppState.addEventListener("change", (state) => {
			if (state === "active" && live) {
				check();
			}
		});
		return () => {
			live = false;
			subscription.remove();
		};
	}, [record, isPlaced]);
}

/** Tests only: forget a report and any check in flight. */
export function resetWidgetPlacedForTest() {
	reported = false;
	checking = false;
}
