import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import {
	beginWidgetSession,
	writeWidgetTimeline,
} from "@/lib/widgets/widget-store";
import type { WidgetSnapshot } from "./widget-headline";
import { widgetTimeline } from "./widget-model";

interface Received {
	at: number;
	snapshot: WidgetSnapshot;
}

/**
 * Keeps the home-screen widget on the signed-in user's snapshot: writes when
 * what it draws changes, and again when the app leaves the foreground, so the
 * widget carries the newest timeline while the app sleeps. Signing out goes
 * through `clearingWidget`, which clears the widget before Clerk's sign-out.
 */
export function useWidgetSync() {
	// The streak and week turn over at local midnight, the quote at UTC midnight.
	const now = useQueryNow(HOUR_MS);
	const snapshot = useQuery(api.widgets.snapshot.get, { now });
	const received = useRef<Received | null>(null);

	// biome-ignore lint/plugin/no-unreasoned-effect: opens a widget-store session (module state) for this signed-in mount.
	useEffect(() => {
		beginWidgetSession();
	}, []);

	// biome-ignore lint/plugin/no-unreasoned-effect: writes the widget timeline when a new snapshot arrives.
	useEffect(() => {
		if (!snapshot) {
			return;
		}
		// The snapshot is the server's answer at `now`, which can be up to an
		// hour back: the timeline starts there, so a midnight where they live
		// (their stored zone, which can differ from the phone's) that fell
		// since still turns the widget over.
		received.current = { at: now, snapshot };
		writeWidgetTimeline(widgetTimeline(snapshot, Date.now(), now)).catch(
			() => undefined
		);
	}, [snapshot, now]);

	// biome-ignore lint/plugin/no-unreasoned-effect: rewrites the widget timeline when the app leaves the foreground (AppState).
	useEffect(() => {
		const subscription = AppState.addEventListener("change", (state) => {
			const last = received.current;
			if (state === "active" || !last) {
				return;
			}
			writeWidgetTimeline(widgetTimeline(last.snapshot, Date.now(), last.at), {
				force: true,
			}).catch(() => undefined);
		});
		return () => subscription.remove();
	}, []);
}
