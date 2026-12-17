// Relative on purpose: the widget layouts import this file, and expo-widgets bundles them
// with a Metro config that resolves only relative paths (anything else becomes an empty module).
import { THEME_BY_ID } from "../../design/themes";
import { APP_SCHEME } from "../app-scheme";
import { NO_WEEK, type WidgetWeek } from "./week-payload";
import {
	PINNED_SHOWS,
	type PinnedShow,
	WIDGET_QUICK_ACTIONS,
	type WidgetQuickAction,
} from "./widget-configuration";

/**
 * What the app writes to the Xolace widget (#950). The widget runs in its own
 * runtime and can't import the app's theme or copy, so every field is
 * display-ready text or a colour. A widget is a public surface (ADR 0005):
 * only the keys below ever leave the app, and `widget-model.test.ts` fails if
 * a payload carries any other. Add a key here and to that test together.
 */
export interface WidgetPayload {
	/** The quick action's label. */
	actionLabel: string;
	/** The quick action's deep link. */
	actionUrl: string;
	/**
	 * The App Group folder (a `file://` URL ending in "/") holding the widget's
	 * art, Flux's poses (`widget-art.ts`); "" until the app has copied them
	 * there, and the layout then draws without Flux. Set where the widget is
	 * written, never by the model.
	 */
	artDirectory: string;
	/** One quiet line under the headline on the medium widget; may be empty. */
	detail: string;
	/**
	 * The small label over the headline ("Check-in", "Your streak"): what kind
	 * of thing it is, never anything from it.
	 */
	eyebrow: string;
	/** The full headline (medium widget). */
	headline: string;
	/** The short headline (small widget). */
	headlineShort: string;
	/**
	 * Which headline this is, in the priority order (#950): a waiting
	 * follow-up (its headline may be a sentence, the card's own words), an
	 * unopened letter, a streak not kept yet after 18:00, a new badge, a
	 * showing-up fact; or signed out. Layouts draw a fact or neutral headline
	 * large and every other kind as a sentence.
	 */
	kind:
		| "follow-up"
		| "letter"
		| "streak-at-risk"
		| "achievement"
		| "fact"
		| "neutral"
		| "quote";
	/**
	 * The lock screen (#955), the same whichever headline leads: the circle's
	 * number (the streak, or days showed up while it is 0; "" before a first
	 * day, when the circle shows the name), the caption over it, and the inline
	 * line beside the date ("Day 6 · Xolace").
	 */
	lockCount: string;
	lockCountKind: "streak" | "days" | "sparks" | "";
	lockCountLabel: string;
	/**
	 * The lock screen's rectangle (#955): two lines at most, so it can say more
	 * than the small widget's big type ("A letter came for you"). A follow-up's
	 * is only that a check-in waits, never the card's words, and a new badge's
	 * never its title (both can run past two lines).
	 */
	lockHeadline: string;
	lockInline: string;
	/**
	 * The lock screen's rectangle leads with the showing-up fact, as a short
	 * title ("Day 6", "12 days"; "" before a first day, when it leads with
	 * the eyebrow), and both lock-screen shapes mark it with its symbol:
	 * `lockCountKind` says which count it is ("" when there is none).
	 */
	lockTitle: string;
	palette: { light: WidgetColors; dark: WidgetColors };
	/**
	 * What a widget pinned to each thing shows (#956, iOS 17+), in place of
	 * the headline fields above. Each placed widget picks one in its own
	 * settings (`widget-configuration.ts`), so every entry carries them all.
	 * Never the headline Xolace chose: a pinned widget keeps to its thing.
	 */
	pinned: Record<PinnedShow, PinnedView>;
	/**
	 * A pinned widget's quick action, the one its settings name. It also
	 * opens on a tap anywhere, as an unpinned widget's does.
	 */
	quickActions: Record<WidgetQuickAction, WidgetAction>;
	/**
	 * The streak beside the eyebrow on the medium and large widgets, the
	 * number alone ("12"); "" while none is lit.
	 */
	streak: string;
	/**
	 * Whether today counts yet: the lock screen's circle closes its ring once
	 * it does. Never a loss: until then the ring is only open.
	 */
	todayCounts: boolean;
	/** Where a tap anywhere else on the widget goes. */
	url: string;
	/**
	 * The large "your week" widget's extra (#957), drawn beside the headline
	 * and quick action (or a pinned view) the other sizes show.
	 */
	week: WidgetWeek;
}

/** A quick action: its label, and the link it (and a tap anywhere) opens. */
export interface WidgetAction {
	label: string;
	url: string;
}

export const PINNED_VIEW_KEYS = [
	"kind",
	"eyebrow",
	"headline",
	"headlineShort",
	"lockHeadline",
	"detail",
	"lockCount",
	"lockCountLabel",
	"lockInline",
	"lockTitle",
	"lockCountKind",
] as const satisfies readonly (keyof WidgetPayload)[];

/** What a pinned widget draws in place of the headline fields. */
export type PinnedView = Pick<WidgetPayload, (typeof PINNED_VIEW_KEYS)[number]>;

export const WIDGET_PAYLOAD_KEYS = [
	"kind",
	"eyebrow",
	"headline",
	"headlineShort",
	"lockHeadline",
	"detail",
	"actionLabel",
	"actionUrl",
	"url",
	"lockCount",
	"lockCountLabel",
	"lockInline",
	"lockTitle",
	"lockCountKind",
	"todayCounts",
	"pinned",
	"quickActions",
	"week",
	"streak",
	"artDirectory",
	"palette",
] as const satisfies readonly (keyof WidgetPayload)[];

export const WIDGET_PALETTE_KEYS = [
	"background",
	"foreground",
	"muted",
	"accent",
	"onAccent",
] as const;

export type WidgetColors = Record<(typeof WIDGET_PALETTE_KEYS)[number], string>;

/** The widget's colours, from the Default theme (a widget can't read CSS variables). */
function colorsFor(mode: "light" | "dark"): WidgetColors {
	// A record lookup: missing if the Default theme were ever renamed.
	const entry: (typeof THEME_BY_ID)[string] | undefined = THEME_BY_ID.default;
	const theme = entry?.[mode] ?? {};
	const pick = (name: string) => {
		const value = theme[name];
		if (!value) {
			throw new Error(`The Default theme has no ${mode} "${name}" colour`);
		}
		return value;
	};
	return {
		accent: pick("accent"),
		background: pick("background"),
		foreground: pick("foreground"),
		muted: pick("muted"),
		onAccent: pick("accent-foreground"),
	};
}

export const WIDGET_PALETTE: WidgetPayload["palette"] = {
	dark: colorsFor("dark"),
	light: colorsFor("light"),
};

/**
 * A link into the app, tagged `from=widget` so opens from a widget can be
 * told apart. `path` is a route without its leading slash; "" is the app root.
 */
export function widgetLink(
	path: string,
	params: Record<string, string> = {}
): string {
	// No URLSearchParams: this also runs where the widget gallery is built.
	const query = Object.entries({ ...params, from: "widget" })
		.map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
		.join("&");
	return `${APP_SCHEME}://${path}?${query}`;
}

/** Before the app has ever run (and in the widget gallery): a welcome, nothing personal. */
export function welcomePayload(): WidgetPayload {
	const welcome = "Welcome to Xolace";
	return { ...neutralPayload(), headline: welcome, lockHeadline: welcome };
}

/**
 * Signed out: nothing about anyone, just a way in. A pinned widget says the
 * same, whatever it's pinned to, and each of its quick actions opens the app.
 */
export function neutralPayload(): WidgetPayload {
	const open = widgetLink("");
	const view: PinnedView = {
		detail: "",
		eyebrow: "Xolace",
		headline: "Open Xolace",
		headlineShort: "Xolace",
		kind: "neutral",
		lockCount: "",
		lockCountKind: "",
		lockCountLabel: "",
		lockHeadline: "Open Xolace",
		lockInline: "Xolace",
		lockTitle: "",
	};
	const action: WidgetAction = { label: "Open", url: open };
	return {
		...view,
		actionLabel: action.label,
		actionUrl: action.url,
		artDirectory: "",
		palette: WIDGET_PALETTE,
		pinned: sameForEach(PINNED_SHOWS, view),
		quickActions: sameForEach(WIDGET_QUICK_ACTIONS, action),
		streak: "",
		todayCounts: false,
		url: open,
		week: NO_WEEK,
	};
}

/** `value` under every key. */
function sameForEach<K extends string, V>(
	keys: readonly K[],
	value: V
): Record<K, V> {
	return Object.fromEntries(keys.map((key) => [key, value])) as Record<K, V>;
}
