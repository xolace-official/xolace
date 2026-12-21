import { KIT_TIMER_MINUTES } from "@xolace/backend/shared";
import {
	type KitPageItem,
	knownKind,
} from "@/components/support-kit/support-kit-model";
import type { InstalledKit } from "../kit-page-model";

/**
 * What a plain item does on their copy (#1235): a timer runs for their minutes
 * (the maker's until they set their own), a reach out slot goes through to the
 * person it holds. Pure: no React, no Convex.
 */

/** A phone contact picked for a slot, kept on this phone only. */
export interface DeviceContact {
	contactId: string;
	name: string;
	/** The number to call or message, as the phone's contact holds it. */
	number: string;
}

/** This phone's contact fills for one installed kit, by item key. */
export type DeviceFills = Readonly<Record<string, DeviceContact>>;

export type ReachOutFill =
	| { kind: "person"; name: string }
	| ({ kind: "contact" } & DeviceContact);

export type PlainAction =
	| { kind: "timer"; minutes: number }
	| { kind: "reach_out"; slot: string; fill: ReachOutFill | null };

type InstalledTool = InstalledKit["tools"][number];

/** The key a device fill is kept under: one install's one item. */
export const deviceFillKey = (installId: string, itemKey: string) =>
	`${installId}:${itemKey}`;

/** One installed kit's fills, out of every fill this phone keeps. */
export function fillsFor(
	installId: string | null,
	all: Readonly<Record<string, DeviceContact>>
): DeviceFills {
	if (!installId) {
		return {};
	}
	const prefix = deviceFillKey(installId, "");
	const fills: Record<string, DeviceContact> = {};
	for (const [key, contact] of Object.entries(all)) {
		if (key.startsWith(prefix)) {
			fills[key.slice(prefix.length)] = contact;
		}
	}
	return fills;
}

/**
 * The slot's fill as this phone can use it. A contact the server says was
 * filled "on a device" is only this phone's when this phone kept it: on a new
 * phone the slot reads as unfilled, ready to fill again.
 */
function reachOutFill(
	tool: InstalledTool,
	device: DeviceContact | undefined
): ReachOutFill | null {
	const fill = tool.reachOut;
	if (fill?.kind === "person") {
		return { kind: "person", name: fill.name };
	}
	if (fill?.kind === "on_device" && device) {
		return { kind: "contact", ...device };
	}
	return null;
}

/**
 * The action a plain item carries on their copy; null before the kit is added,
 * for an item without one, and for a kind or action this build doesn't know.
 */
export function plainActionOf(
	item: KitPageItem,
	installed: InstalledKit | null,
	fills: DeviceFills
): PlainAction | null {
	const tool = installed?.tools.find((t) => t.itemKey === item.itemKey);
	if (!tool || item.unavailable || knownKind(item.kind) !== "plain") {
		return null;
	}
	switch (item.action?.kind) {
		case "timer":
			return {
				kind: "timer",
				minutes: tool.timerMinutes ?? item.action.minutes,
			};
		case "reach_out":
			return {
				fill: reachOutFill(tool, fills[item.itemKey]),
				kind: "reach_out",
				slot: item.action.slot,
			};
		default:
			return null;
	}
}

/**
 * Whether the card offers "I did it": any item drawn as plain on their copy
 * (a plain item, a kind this build doesn't know, content that's gone).
 */
export function offersDidIt(
	item: KitPageItem,
	installed: InstalledKit | null
): boolean {
	const drawnPlain = item.unavailable || knownKind(item.kind) === "plain";
	const added =
		installed?.tools.some((t) => t.itemKey === item.itemKey) ?? false;
	return drawnPlain === true && added;
}

/** The minutes a timer's picker offers, within the server's range. */
export const TIMER_CHOICES = [1, 2, 3, 5, 10, 15, 20, 25, 30, 45, 60, 90, 120]
	.filter((m) => m >= KIT_TIMER_MINUTES.min && m <= KIT_TIMER_MINUTES.max)
	.sort((a, b) => a - b);

/** The next choice up or down from their minutes, which may sit between choices. */
export function stepMinutes(minutes: number, direction: 1 | -1): number {
	const next =
		direction === 1
			? TIMER_CHOICES.find((m) => m > minutes)
			: TIMER_CHOICES.findLast((m) => m < minutes);
	return next ?? minutes;
}

const MOBILE_LABEL = /mobile|cell|iphone/i;

/** A picked contact's number to reach them on: a mobile one first, else the first. */
export function reachableNumber(
	phones: readonly { label?: string; number?: string }[] | undefined
): string | null {
	const usable = (phones ?? []).filter((p) => p.number?.trim());
	const mobile = usable.find((p) => MOBILE_LABEL.test(p.label ?? ""));
	return (mobile ?? usable[0])?.number?.trim() ?? null;
}

/**
 * What to call a picked contact. The iOS picker leaves `name` out, so it is
 * built from their parts, then the number when the card holds no name at all.
 */
export function contactName(
	contact: {
		company?: string;
		firstName?: string;
		lastName?: string;
		name?: string;
	},
	number: string
): string {
	const parts = [contact.firstName, contact.lastName]
		.map((part) => part?.trim())
		.filter(Boolean);
	return (
		contact.name?.trim() || parts.join(" ") || contact.company?.trim() || number
	);
}

/** A `tel:` or `sms:` link to a number, or Messages with no one picked yet. */
export function reachOutUrl(how: "call" | "message", number?: string): string {
	const digits = number ? number.replace(/[^\d+]/g, "") : "";
	return `${how === "call" ? "tel" : "sms"}:${digits}`;
}
