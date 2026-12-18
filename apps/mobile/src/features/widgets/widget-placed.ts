import { useEffect } from "react";
import { AppState } from "react-native";

/**
 * Placing a widget (#959). The device knows whether a Xolace widget is on a
 * home or lock screen (`@/modules/widget-info`); the signed-in host asks it
 * when it mounts and each time the app comes back to the foreground, and
 * reports the first "yes" to the server, which awards the one-off for placing
 * a widget. A report that lands ends the asking while that account stays
 * signed in (the host's mount): the award is earned once per user, and the
 * server ignores repeats, so the next account to sign in asks afresh. A failed
 * report or a device that can't answer just waits for the next foreground.
 */

/**
 * While mounted (signed in), asks `isPlaced` on mount and on every return to
 * the foreground, and reports a placed widget once with `record`.
 */
export function useRecordWidgetPlaced(
	record: (args: { event: "placed" }) => Promise<unknown>,
	isPlaced: () => Promise<boolean>
) {
	// biome-ignore lint/plugin/no-unreasoned-effect: checks the native widget placement on mount and on each return to the foreground, and reports it to Convex.
	useEffect(() => {
		let live = true;
		let reported = false;
		let checking = false;
		const check = () => {
			if (reported || checking) {
				return;
			}
			checking = true;
			isPlaced()
				.then(async (placed) => {
					if (!(placed && live)) {
						return;
					}
					await record({ event: "placed" });
					reported = true;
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
