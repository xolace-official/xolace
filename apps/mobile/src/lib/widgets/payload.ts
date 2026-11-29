// Relative on purpose: the widget layouts import this file, and expo-widgets bundles them
// with a Metro config that resolves only relative paths (anything else becomes an empty module).
import { THEME_BY_ID } from "../../design/themes";
import { APP_SCHEME } from "../app-scheme";

/**
 * What the app writes to the Xolace widget (#950). The widget runs in its own
 * runtime and can't import the app's theme or copy, so every field is
 * display-ready text or a colour. A widget is a public surface (ADR 0005):
 * only the keys below ever leave the app, and `widget-model.test.ts` fails if
 * a payload carries any other. Add a key here and to that test together.
 */
export type WidgetPayload = {
	/**
	 * Which layout the widget draws: a showing-up fact, a waiting follow-up
	 * (its headline may be a sentence, the card's own words), or signed out.
	 */
	kind: "fact" | "follow-up" | "neutral";
	/** The full headline (medium widget). */
	headline: string;
	/** The short headline (small widget, later the lock screen). */
	headlineShort: string;
	/** One quiet line under the headline on the medium widget; may be empty. */
	detail: string;
	/** The quick action's label. */
	actionLabel: string;
	/** The quick action's deep link. */
	actionUrl: string;
	/** Where a tap anywhere else on the widget goes. */
	url: string;
	palette: { light: WidgetColors; dark: WidgetColors };
};

export const WIDGET_PAYLOAD_KEYS = [
	"kind",
	"headline",
	"headlineShort",
	"detail",
	"actionLabel",
	"actionUrl",
	"url",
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
	const theme = THEME_BY_ID.default?.[mode] ?? {};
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
	return { ...neutralPayload(), headline: "Welcome to Xolace" };
}

/** Signed out: nothing about anyone, just a way in. */
export function neutralPayload(): WidgetPayload {
	const open = widgetLink("");
	return {
		actionLabel: "Open",
		actionUrl: open,
		detail: "",
		headline: "Open Xolace",
		headlineShort: "Xolace",
		kind: "neutral",
		palette: WIDGET_PALETTE,
		url: open,
	};
}
