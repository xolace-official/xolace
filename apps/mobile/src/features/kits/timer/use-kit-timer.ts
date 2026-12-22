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
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { playSessionComplete } from "@/lib/haptics";
import { KIT_TIMER_NOTICE } from "@/lib/notification-suppression";
import { KIT_TIMER } from "../copy";
import { replaceNotice } from "./end-notice";
import type { KitTimerScreenData } from "./timer-data";
import {
	leftMs,
	noticeSeconds,
	progress,
	startRun,
	type TimerRun,
} from "./timer-model";

const TICK_MS = 250;

/**
 * Rings when the phone is locked or the app is away; asks for nothing. It
 * names the item only when the server says it may (`sayable`).
 */
async function scheduleEnd(seconds: number, sayable: string | undefined) {
	const { status } = await getPermissionsAsync();
	if (status !== "granted" || seconds <= 0) {
		return null;
	}
	return scheduleNotificationAsync({
		content: {
			body: KIT_TIMER.notificationBody,
			data: { type: KIT_TIMER_NOTICE },
			title: sayable ?? KIT_TIMER.notification,
		},
		trigger: { seconds, type: SchedulableTriggerInputTypes.TIME_INTERVAL },
	});
}

/** Where the timer reads its item: their copy's, by install and item key. */
export interface KitTimerItem {
	installId: string;
	itemKey: string;
}

/**
 * The timer item as the server has it: their minutes, its name, and the name
 * its end notice may show (`sayable`, absent when none may). `null`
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
	sayable,
}: KitTimerItem & {
	minutes: number;
	name: string;
	sayable?: string;
}): KitTimerScreenData {
	const markUsed = useMutation(api.kits.itemUse.markUsed);
	const [run] = useState<TimerRun>(() => startRun(minutes, Date.now()));
	const [now, setNow] = useState(() => Date.now());
	const ended = useRef<boolean>(false);
	const notice = useRef<Promise<string | null>>(Promise.resolve(null));
	const named = useRef<string | undefined>(undefined);
	const done = leftMs(run, now) === 0;

	// biome-ignore lint/plugin/no-unreasoned-effect: sets the run's end notice, and again for what's left when the server's read says the notice may name the item (a timer started offline sets it before that read); the old one goes once the new one is set (`replaceNotice`).
	useEffect(() => {
		const takenBack = named.current !== undefined && sayable === undefined;
		named.current = sayable;
		const next = scheduleEnd(noticeSeconds(run, Date.now()), sayable).catch(
			() => null
		);
		notice.current = replaceNotice(
			notice.current,
			next,
			takenBack,
			cancelScheduledNotificationAsync
		);
	}, [run, sayable]);

	// biome-ignore lint/plugin/no-unreasoned-effect: calls off the end notice when the screen closes before the run ends.
	useEffect(
		() => () => {
			if (!ended.current) {
				notice.current
					.then((id) => (id ? cancelScheduledNotificationAsync(id) : undefined))
					.catch(() => undefined);
			}
		},
		[]
	);

	// biome-ignore lint/plugin/no-unreasoned-effect: runs the timer's clock (an interval, and a catch-up when the app comes back); it marks the tool used the moment the clock ends.
	useEffect(() => {
		const tick = () => {
			const at = Date.now();
			setNow(at);
			if (ended.current || leftMs(run, at) > 0) {
				return;
			}
			ended.current = true;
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
