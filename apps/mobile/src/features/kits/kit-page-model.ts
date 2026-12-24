import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import {
	type KitPageItem,
	knownKind,
} from "@/components/support-kit/support-kit-model";
import type { KitPageFrom } from "@/lib/kit-analytics";
import { makerBlockOf } from "./block/block-model";
import { type DeviceContact, fillsFor } from "./items/device-fills";
import type { KitPageState } from "./kit-page-data";
import type { KitLinkOrigin } from "./link/kit-link-model";
import { reviewShown } from "./review-state";

type PageRead = FunctionReturnType<typeof api.kits.page.get>;
export type DelistedKit = NonNullable<
	Exclude<PageRead, { kind: "closed" }>["delisted"]
>;
export type TakenDownKit = NonNullable<
	Exclude<PageRead, { kind: "closed" }>["takenDown"]
>;
export type HeldBackKit = NonNullable<
	Exclude<PageRead, { kind: "closed" }>["heldBack"]
>;
export type InstalledKit = NonNullable<
	Exclude<PageRead, { kind: "closed" }>["installed"]
>;

/**
 * What the page draws from `kits.page.get`: loading until it answers, closed
 * unless on the shelf or shared by link. `contacts` is every reach out contact this phone keeps.
 */
export function pageState(
	page: PageRead | undefined,
	contacts: Readonly<Record<string, DeviceContact>> = {},
	deviceKey: string | null = null
): KitPageState {
	if (page === undefined) {
		return { phase: "loading" };
	}
	if (page.kind === "shelf" || page.kind === "link_only") {
		const linkOnly = page.kind === "link_only";
		const canSend = page.canSubmit === true;
		const forLink = page.delisted?.linkFix === true;
		return {
			canEdit: page.canEdit === true,
			canRemix: page.canRemix === true,
			canSendFix: canSend && forLink,
			canShare: page.canShare,
			canSubmit: canSend && !forLink,
			contacts: fillsFor(page.installed ?? null, contacts, deviceKey),
			...(page.delisted ? { delisted: page.delisted } : {}),
			...(page.heldBack ? { heldBack: page.heldBack } : {}),
			...(page.howItsGoing ? { howItsGoing: page.howItsGoing } : {}),
			installed: page.installed ?? null,
			isMaker: page.isMaker,
			kit: page.kit,
			linkOnly,
			...makerBlockOf(page),
			neverShared: page.neverShared === true,
			nothingLeft: page.nothingLeft === true,
			onShelf: page.onShelf === true,
			phase: "ready",
			review: reviewShown(page.review),
			sharing: page.sharing === true,
			...(page.takenDown ? { takenDown: page.takenDown } : {}),
			unchecked: linkOnly && !page.isMaker,
			// Nothing to send while part of it can't go out.
			unsent: page.unsent === true && !page.heldBack,
			...(page.xolacerProfileId
				? { xolacerProfileId: page.xolacerProfileId }
				: {}),
		};
	}
	return { phase: "closed" };
}

/**
 * How a maker takes their kit back from the page's menu (#1246): off the shelf,
 * its link with it, or by closing the link of one that's only shared.
 */
export function takeOut({
	onShelf,
	sharing,
}: {
	onShelf: boolean;
	sharing: boolean;
}): "link" | "shelf" | null {
	if (onShelf) {
		return "shelf";
	}
	return sharing ? "link" : null;
}

/**
 * The top block's control: Add, then "In your kits" once added. A maker has
 * their own kit from the start, so they see Add only once they removed it.
 */
export const addControl = (kit: {
	installed: InstalledKit | null;
}): "add" | "in_your_kits" => (kit.installed ? "in_your_kits" : "add");

/** Which kit a page is for: by its id, or by a share link's and how that came in. */
export type KitAt =
	| { kitId: string }
	| { origin: KitLinkOrigin; shareId: string };

/** How a kit's own route was reached, from its `from` param; anything else is the shelf. */
export function kitPageFrom(param: string | undefined): KitPageFrom {
	return param === "installed" ? param : "shelf";
}

const LINK_SOURCE = {
	link: "link_in_app",
	paste: "link_after_install_paste",
	referrer: "link_after_install_referrer",
} as const satisfies Record<KitLinkOrigin, string>;

/** Where an Add from this page came from, as `kits.install.add`'s `source`. */
export const installSource = (at: KitAt) =>
	"shareId" in at ? LINK_SOURCE[at.origin] : ("shelf" as const);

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

/**
 * What an item on their copy is besides the kit's (#1243): in their own words,
 * or kept after its maker took it out.
 */
export function itemMarks(
	installed: InstalledKit | null,
	itemKey: string
): { dropped: boolean; edited: boolean } {
	const tool = installed?.tools.find((t) => t.itemKey === itemKey);
	return { dropped: tool?.dropped === true, edited: tool?.edited === true };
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
	| { itemKey: string; kind: "makers" | "remove" | "restore" };

const ITEM_CHANGING = {
	makers: "taking_makers",
	remove: "removing",
	restore: "adding_back",
} as const;

/**
 * What one item's Remove or Add it back shows while a change runs: this item
 * being removed or added back, or waiting on another change (its button
 * disabled). Null when nothing runs.
 */
export function itemChanging(
	changing: KitChange | null | undefined,
	itemKey: string
): "removing" | "adding_back" | "taking_makers" | "waiting" | null {
	if (!changing) {
		return null;
	}
	if (changing.kind === "kit" || changing.itemKey !== itemKey) {
		return "waiting";
	}
	return ITEM_CHANGING[changing.kind];
}
