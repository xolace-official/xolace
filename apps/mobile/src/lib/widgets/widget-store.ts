import { captureException } from "@sentry/react-native";
import type { Widget } from "expo-widgets";
import { Platform } from "react-native";
import { signOutFully } from "../signing-out";
import { clearAccountDeviceData } from "../storage/account-device-data";
import { neutralPayload, type WidgetPayload } from "./payload";
import {
	type QuickActionPayload,
	quickActionPayloadFrom,
} from "./quick-action-payload";

/**
 * One dated widget state. iOS draws each from its date on; Android only the first, so
 * there the 18:00 and midnight flips wait for the next write, and the widget's dark mode
 * follows the system theme only when it redraws.
 */
export interface WidgetTimelineEntry {
	date: Date;
	payload: WidgetPayload;
}

interface Dated<P> {
	date: Date;
	payload: P;
}

/** Every widget kind the app writes; a kind this build or platform lacks is null. */
interface Widgets {
	quickAction: Widget<QuickActionPayload> | null;
	xolace: Widget<WidgetPayload> | null;
}

let loading: Promise<Widgets> | null = null;
/** Bumped by every write and by sign-out: an older write that finishes late is dropped. */
let generation = 0;
/** False from sign-out until the sync host mounts for the next account. */
let sessionOpen = false;
/** What the widget was last given, so an unchanged snapshot writes nothing. */
let lastDrawn: string | null = null;

/**
 * expo-widgets throws on import when the native module is missing (a dev
 * client built before widgets, web), so the widgets load lazily, once, and a
 * failure leaves that widget alone for the rest of the run. The quick-action
 * widget is iOS only: elsewhere its module is a null stub.
 */
function loadWidgets(): Promise<Widgets> {
	loading ??= Promise.all([
		import("./xolace-widget")
			.then((module) => module.default ?? null)
			.catch(() => null),
		import("./quick-action-widget")
			.then((module) => module.default ?? null)
			.catch(() => null),
	]).then(([xolace, quickAction]) => ({ quickAction, xolace }));
	return loading;
}

const hasAny = (widgets: Widgets) =>
	widgets.xolace !== null || widgets.quickAction !== null;

/** Where the widget's art was copied, or "" (`widget-art.ts`, loaded lazily for its images). */
function artFolder(): Promise<string> {
	return import("./widget-art")
		.then((module) => module.widgetArtDirectory())
		.catch(() => "");
}

/**
 * How long a write waits for the art before drawing without it. The copy
 * runs once a run and is usually quick, so waiting keeps the widget from
 * flashing without Flux on every launch; a slow one can't hold back the news.
 */
const ART_WAIT_MS = 1500;

/** The art folder if it's ready within `ART_WAIT_MS`, else "". */
function artFolderSoon(): Promise<string> {
	return Promise.race([
		artFolder(),
		new Promise<string>((resolve) => {
			setTimeout(() => resolve(""), ART_WAIT_MS);
		}),
	]);
}

const withArt = (
	entries: readonly WidgetTimelineEntry[],
	artDirectory: string
): WidgetTimelineEntry[] =>
	entries.map((entry) => ({
		...entry,
		payload: { ...entry.payload, artDirectory },
	}));

function draw<P extends object>(
	widget: Widget<P>,
	entries: readonly Dated<P>[]
) {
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
		captureException(error, { tags: { area: "widgets", op: "draw" } });
	}
}

/**
 * Draw every widget from the Xolace widget's timeline: the quick-action one
 * takes each entry's quick actions (their links change with what's waiting,
 * a check-in's card) and the same art.
 */
function drawAll(
	widgets: Widgets,
	entries: readonly WidgetTimelineEntry[],
	artDirectory: string
) {
	if (widgets.xolace) {
		draw(widgets.xolace, withArt(entries, artDirectory));
	}
	if (widgets.quickAction) {
		draw(
			widgets.quickAction,
			entries.map((entry) => ({
				date: entry.date,
				payload: quickActionPayloadFrom(
					entry.payload.quickActions,
					artDirectory
				),
			}))
		);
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
	const widgets = await loadWidgets();
	const artDirectory = hasAny(widgets) ? await artFolderSoon() : "";
	if (!hasAny(widgets) || thisWrite !== generation || !sessionOpen) {
		return;
	}
	drawAll(widgets, entries, artDirectory);
	lastDrawn = key;
	if (!artDirectory) {
		// The copy was slow (or failed: then it stays ""): add Flux once it
		// lands, unless a newer write or a sign-out came first.
		const late = await artFolder();
		if (late && thisWrite === generation && sessionOpen) {
			drawAll(widgets, entries, late);
		}
	}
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
	const widgets = await loadWidgets();
	if (!hasAny(widgets) || thisClear !== generation) {
		return;
	}
	drawAll(widgets, [{ date: new Date(), payload: neutralPayload() }], "");
}

/**
 * `signOut`, with the widget cleared before Clerk drops the session: every
 * sign-out goes through this. It goes on until Clerk has it (`signOutFully`).
 * If Clerk refuses, the account is still signed in, so its writes count
 * again (the next one redraws the widget).
 * What the account kept on the phone about other people goes too
 * (`clearAccountDeviceData`), whether or not the sign-out then succeeds; a
 * failure to clear it never keeps anyone signed in.
 */
export function clearingWidget<T>(signOut: () => Promise<T>) {
	return async (): Promise<T> => {
		await Promise.all([
			clearWidget(),
			clearAccountDeviceData().catch((error: unknown) =>
				captureException(error)
			),
		]);
		try {
			return await signOutFully(signOut);
		} catch (error) {
			sessionOpen = true;
			throw error;
		}
	};
}
