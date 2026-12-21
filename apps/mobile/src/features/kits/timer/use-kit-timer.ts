import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { useMutation, useQuery } from "convex/react";
import {
	cancelScheduledNotificationAsync,
	getPermissionsAsync,
	SchedulableTriggerInputTypes,
	scheduleNotificationAsync,
} from "expo-notifications";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { playSessionComplete } from "@/lib/haptics";
import { KIT_TIMER_NOTICE } from "@/lib/notification-suppression";
import { KIT_TIMER } from "../copy";
import type { KitTimerScreenData } from "./timer-data";
import { leftMs, progress, startRun, type TimerRun } from "./timer-model";

const TICK_MS = 250;

/** Rings when the phone is locked or the app is away; asks for nothing. */
async function scheduleEnd(minutes: number) {
	const { status } = await getPermissionsAsync();
	if (status !== "granted") {
		return null;
	}
	return scheduleNotificationAsync({
		content: {
			body: KIT_TIMER.notificationBody,
			data: { type: KIT_TIMER_NOTICE },
			title: KIT_TIMER.notification,
		},
		trigger: {
			seconds: minutes * 60,
			type: SchedulableTriggerInputTypes.TIME_INTERVAL,
		},
	});
}

/** Where the timer reads its item: their copy's, by install and item key. */
export interface KitTimerItem {
	installId: string;
	itemKey: string;
}

/**
 * The timer item as the server has it: their minutes and its name. `null`
 * when kits are switched off, or the copy or item isn't theirs or no timer;
 * `undefined` while it loads.
 */
export function useKitTimerItem({ installId, itemKey }: KitTimerItem) {
	return useQuery(api.kits.itemUse.timer, { installId, itemKey });
}

/**
 * A kit's timer item, running (#1235). When it ends it marks the item's tool
 * used (`timer_done`, through the kit, which checks it is still theirs and
 * kits are on); left early it doesn't, and its notice is called off.
 * Ending while the app is away counts once the app comes back to it: a phone
 * that closes the app mid-run rings (when notifications are on) but counts nothing.
 */
export function useKitTimerRun({
	installId,
	itemKey,
	minutes,
	name,
}: KitTimerItem & { minutes: number; name: string }): KitTimerScreenData {
	const markUsed = useMutation(api.kits.itemUse.markUsed);
	const [run] = useState<TimerRun>(() => startRun(minutes, Date.now()));
	const [now, setNow] = useState(() => Date.now());
	const done = leftMs(run, now) === 0;

	// biome-ignore lint/plugin/no-unreasoned-effect: runs the timer's clock (an interval, and a catch-up when the app comes back) and holds its end notice while the screen is open; it marks the tool used the moment the clock ends.
	useEffect(() => {
		let ended = false;
		const notice = scheduleEnd(run.minutes).catch(() => null);
		const tick = () => {
			const at = Date.now();
			setNow(at);
			if (ended || leftMs(run, at) > 0) {
				return;
			}
			ended = true;
			clearInterval(clock);
			playSessionComplete();
			markUsed({
				installId: installId as Id<"kit_installs">,
				itemKey,
				signal: "timer_done",
			}).catch((error: unknown) => captureException(error));
		};
		const clock = setInterval(tick, TICK_MS);
		const back = AppState.addEventListener("change", (state) => {
			if (state === "active") {
				tick();
			}
		});
		return () => {
			clearInterval(clock);
			back.remove();
			if (!ended) {
				notice
					.then((id) => (id ? cancelScheduledNotificationAsync(id) : undefined))
					.catch(() => undefined);
			}
		};
	}, [installId, itemKey, markUsed, run]);

	return {
		actions: { close },
		state: {
			done,
			leftMs: leftMs(run, now),
			name,
			phase: "running",
			progress: progress(run, now),
		},
	};
}

const close = () => router.back();

/** The timer before it runs: loading, or closed (kits off, or not theirs). */
export const kitTimerWaiting = (
	phase: "closed" | "loading"
): KitTimerScreenData => ({ actions: { close }, state: { phase } });
