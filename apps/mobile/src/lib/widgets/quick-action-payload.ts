// Relative on purpose: the quick-action layout imports this file, and expo-widgets bundles
// it with a Metro config that resolves only relative paths (see payload.ts).
import { type WidgetAction, widgetLink } from "./payload";
import {
	WIDGET_QUICK_ACTIONS,
	type WidgetQuickAction,
} from "./widget-configuration";

/**
 * What the app writes to the quick-action widget: every action, so each placed
 * widget can draw the one its settings pick. Nothing about the user: the same
 * words for everyone (a public surface, ADR 0005), and links that open the
 * action (Check in opens a waiting check-in, else Reflect). `artDirectory` is
 * Flux's art in the App Group, "" until copied (`widget-art.ts`).
 * `quick-action-payload.test.ts` pins the keys; add one there too.
 */
export interface QuickActionPayload {
	actions: Record<WidgetQuickAction, QuickActionTile>;
	artDirectory: string;
}

/** One action as the widget draws it: its name, a line under it, and its link. */
export interface QuickActionTile {
	label: string;
	line: string;
	url: string;
}

export const QUICK_ACTION_PAYLOAD_KEYS = [
	"actions",
	"artDirectory",
] as const satisfies readonly (keyof QuickActionPayload)[];
export const QUICK_ACTION_TILE_KEYS = [
	"label",
	"line",
	"url",
] as const satisfies readonly (keyof QuickActionTile)[];

/**
 * Each action's words, shared with the Xolace widget's pinned quick action.
 * The lines follow Today's doors where it has one.
 */
export const QUICK_ACTION_WORDS: Record<
	WidgetQuickAction,
	{ label: string; line: string }
> = {
	checkIn: { label: "Check in", line: "How are you doing?" },
	sit: { label: "Sit", line: "Breathe first" },
	talk: { label: "Talk", line: "Say it out loud" },
	vent: { label: "Vent", line: "Let it rip" },
};

/** Where each action goes with nothing waiting (the gallery, a fresh install). */
const DEFAULT_LINKS: Record<WidgetQuickAction, string> = {
	checkIn: widgetLink("reflect"),
	sit: widgetLink("sit-with-this"),
	talk: widgetLink("talk"),
	vent: widgetLink("voice-vent"),
};

/** The widget's payload from each action's link; the words are fixed. */
function quickActionPayload(
	links: Record<WidgetQuickAction, string>,
	artDirectory = ""
): QuickActionPayload {
	const actions = Object.fromEntries(
		WIDGET_QUICK_ACTIONS.map((action) => [
			action,
			{ ...QUICK_ACTION_WORDS[action], url: links[action] },
		])
	) as Record<WidgetQuickAction, QuickActionTile>;
	return { actions, artDirectory };
}

/** From the Xolace widget's quick actions, which carry the live links. */
export function quickActionPayloadFrom(
	actions: Record<WidgetQuickAction, WidgetAction>,
	artDirectory = ""
): QuickActionPayload {
	const links = Object.fromEntries(
		WIDGET_QUICK_ACTIONS.map((action) => [action, actions[action].url])
	) as Record<WidgetQuickAction, string>;
	return quickActionPayload(links, artDirectory);
}

/** Before the app has run, and in the widget gallery. */
export const initialQuickActionPayload = () =>
	quickActionPayload(DEFAULT_LINKS);
