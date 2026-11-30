import * as Sentry from "@sentry/react-native";
import type { Widget } from "expo-widgets";
import { Platform } from "react-native";
import { neutralPayload, type WidgetPayload } from "./payload";

/** One dated widget state. iOS draws each from its date on; Android only the first. */
export type WidgetTimelineEntry = { date: Date; payload: WidgetPayload };

type XolaceWidget = Widget<WidgetPayload>;

let loading: Promise<XolaceWidget | null> | null = null;
/** Bumped by every write and by sign-out: an older write that finishes late is dropped. */
let generation = 0;
/** False from sign-out until the sync host mounts for the next account. */
let sessionOpen = false;
/** What the widget was last given, so an unchanged snapshot writes nothing. */
let lastDrawn: string | null = null;

/**
 * expo-widgets throws on import when the native module is missing (a dev
 * client built before widgets, web), so it loads lazily, once, and a failure
 * leaves the widget alone for the rest of the run.
 */
function loadWidget(): Promise<XolaceWidget | null> {
	loading ??= import("./xolace-widget")
		.then((module) => module.default ?? null)
		.catch(() => null);
	return loading;
}

/** Where the widget's art was copied, or "" (`widget-art.ts`, loaded lazily for its images). */
function artFolder(): Promise<string> {
	return import("./widget-art")
		.then((module) => module.widgetArtDirectory())
		.catch(() => "");
}

function draw(widget: XolaceWidget, entries: readonly WidgetTimelineEntry[]) {
	const [first] = entries;
	if (!first) {
		return;
	}
	try {
		if (Platform.OS === "ios") {
			widget.updateTimeline(
				entries.map((entry) => ({ date: entry.date, props: entry.payload }))
			);
		} else {
			widget.updateSnapshot(first.payload);
		}
	} catch (error) {
		Sentry.captureException(error, { tags: { area: "widgets", op: "draw" } });
	}
}

/** The drawn content, without the first entry's date ("now" changes every write). */
const drawnKey = (entries: readonly WidgetTimelineEntry[]) =>
	JSON.stringify(
		entries.map((entry, index) =>
			index === 0 ? entry.payload : [entry.date.getTime(), entry.payload]
		)
	);

/**
 * The sync host mounted for a signed-in account: its writes count again, and
 * a clear still in flight from the last session can't draw over them.
 */
export function beginWidgetSession() {
	sessionOpen = true;
	generation += 1;
}

/**
 * Write the signed-in user's timeline. Skipped when nothing drawn changed,
 * unless `force` (going to the background, so the widget holds the newest
 * state while the app sleeps).
 */
export async function writeWidgetTimeline(
	entries: readonly WidgetTimelineEntry[],
	{ force = false }: { force?: boolean } = {}
): Promise<void> {
	if (!sessionOpen) {
		return;
	}
	const key = drawnKey(entries);
	if (!force && key === lastDrawn) {
		return;
	}
	generation += 1;
	const thisWrite = generation;
	const widget = await loadWidget();
	const artDirectory = widget ? await artFolder() : "";
	if (!widget || thisWrite !== generation || !sessionOpen) {
		return;
	}
	draw(
		widget,
		entries.map((entry) => ({
			...entry,
			payload: { ...entry.payload, artDirectory },
		}))
	);
	lastDrawn = key;
}

/**
 * The widget shows the neutral "Open Xolace", and nothing the old account's
 * sync still has in flight can draw over it. Run on sign-out
 * (`clearingWidget`) and when Clerk ends the session on its own
 * (`useClearWidgetWhileSignedOut`), never because the tree unmounted.
 */
export async function clearWidget(): Promise<void> {
	sessionOpen = false;
	generation += 1;
	const thisClear = generation;
	lastDrawn = null;
	const widget = await loadWidget();
	if (!widget || thisClear !== generation) {
		return;
	}
	draw(widget, [{ date: new Date(), payload: neutralPayload() }]);
}

/**
 * `signOut`, with the widget cleared before Clerk drops the session: every
 * sign-out goes through this. If the sign-out fails the account is still
 * signed in, so its writes count again (the next one redraws the widget).
 */
export function clearingWidget<T>(signOut: () => Promise<T>) {
	return async (): Promise<T> => {
		await clearWidget();
		try {
			return await signOut();
		} catch (error) {
			sessionOpen = true;
			throw error;
		}
	};
}
