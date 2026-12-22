import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import {
	type KitPageItem,
	knownKind,
} from "@/components/support-kit/support-kit-model";
import type { KitPageFrom } from "@/lib/kit-analytics";
import { type DeviceContact, fillsFor } from "./items/device-fills";
import type { KitPageState } from "./kit-page-data";

type PageRead = FunctionReturnType<typeof api.kits.page.get>;
export type InstalledKit = NonNullable<
	Extract<PageRead, { kind: "shelf" }>["installed"]
>;

/**
 * What the page draws from `kits.page.get`: loading until it answers, closed
 * unless on the shelf. `contacts` is every reach out contact this phone keeps.
 */
export function pageState(
	page: PageRead | undefined,
	contacts: Readonly<Record<string, DeviceContact>> = {},
	deviceKey: string | null = null
): KitPageState {
	if (page === undefined) {
		return { phase: "loading" };
	}
	if (page.kind === "shelf") {
		return {
			contacts: fillsFor(page.installed ?? null, contacts, deviceKey),
			installed: page.installed ?? null,
			isMaker: page.isMaker,
			kit: page.kit,
			phase: "ready",
		};
	}
	return { phase: "closed" };
}

/**
 * The top block's control: Add, then "In your kits" once added. The maker's own
 * kit offers no Add: it's already theirs.
 */
export function addControl(kit: {
	installed: InstalledKit | null;
	isMaker: boolean;
}): "add" | "in_your_kits" | null {
	if (kit.installed) {
		return "in_your_kits";
	}
	return kit.isMaker ? null : "add";
}

/** How the route was reached, from its `from` param; anything else is the shelf. */
export function kitPageFrom(param: string | undefined): KitPageFrom {
	return param === "link" || param === "installed" ? param : "shelf";
}

/** Where an Add from this page came from, as `kits.install.add`'s `source`. */
export function installSource(from: KitPageFrom) {
	return from === "link" ? ("link_in_app" as const) : ("shelf" as const);
}

/** What a kit item opens when tapped; null draws it as a card that opens nothing. */
export type ItemOpen =
	| { kind: "exercise" | "track" | "read" | "xolacer"; key: string }
	| { kind: "piece"; key: string; installId: InstalledKit["installId"] }
	| { kind: "vent" | "reflection" };

/**
 * What this item opens for them. A maker's piece plays only from a copy that
 * still has it (the server checks too, #1239), so before the kit is added it
 * opens nothing, like a plain item, a kind this build doesn't know, or content
 * that's gone.
 */
export function itemOpen(
	item: KitPageItem,
	installed: InstalledKit | null
): ItemOpen | null {
	if (item.unavailable) {
		return null;
	}
	const kind = knownKind(item.kind);
	switch (kind) {
		case "exercise":
		case "track":
		case "read":
		case "xolacer":
			return item.contentKey ? { key: item.contentKey, kind } : null;
		case "piece":
			return installed && item.contentKey && toolFor(installed, item.itemKey)
				? { installId: installed.installId, key: item.contentKey, kind }
				: null;
		case "vent":
		case "reflection":
			return { kind };
		default:
			return null;
	}
}

/** The installed copy's tool for an item, when the kit is added. */
export function toolFor(
	installed: InstalledKit | null,
	itemKey: string
): string | null {
	return installed?.tools.find((t) => t.itemKey === itemKey)?.toolId ?? null;
}

/**
 * Where an item stands on their copy: kept (its tool is theirs), removed by them
 * (it can be added back, #1236), or neither before the kit is added.
 */
export function itemOnInstalledKit(
	installed: InstalledKit | null,
	itemKey: string
): "kept" | "removed" | null {
	if (toolFor(installed, itemKey)) {
		return "kept";
	}
	return installed?.removed?.includes(itemKey) ? "removed" : null;
}

/** A change to their copy while it runs (#1236): the whole kit, or one item. */
export type KitChange =
	| { kind: "kit" }
	| { itemKey: string; kind: "remove" | "restore" };

/**
 * What one item's Remove or Add it back shows while a change runs: this item
 * being removed or added back, or waiting on another change (its button
 * disabled). Null when nothing runs.
 */
export function itemChanging(
	changing: KitChange | null | undefined,
	itemKey: string
): "removing" | "adding_back" | "waiting" | null {
	if (!changing) {
		return null;
	}
	if (changing.kind === "kit" || changing.itemKey !== itemKey) {
		return "waiting";
	}
	return changing.kind === "remove" ? "removing" : "adding_back";
}
