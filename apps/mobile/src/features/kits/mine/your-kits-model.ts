import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import { type DeviceContact, orphanFills } from "../items/device-fills";

type MineRead = FunctionReturnType<typeof api.kits.mine.list>;
export type InstalledRow = NonNullable<MineRead>["installed"][number];

export type YourKitsState =
	| { phase: "loading" }
	/** Kits are switched off: the screen says so, and You hides its row. */
	| { phase: "closed" }
	| { phase: "ready"; installed: InstalledRow[] };

/** What "Your kits" draws from `kits.mine.list`. Made by you joins it with making kits. */
export function yourKitsState(read: MineRead | undefined): YourKitsState {
	if (read === undefined) {
		return { phase: "loading" };
	}
	if (read === null) {
		return { phase: "closed" };
	}
	return { installed: read.installed, phase: "ready" };
}

/** `kits.mine.list` lists at most this many; a full list may leave some out. */
const LISTED_AT_MOST = 100;

/**
 * Contacts this phone keeps for kits no longer in Your kits (#1236): removed
 * where the reply never came, removed on another phone, or taken down. Only
 * once the list has loaded, with kits on and every kit in it: never while
 * loading, switched off, or possibly cut short.
 */
export function contactsToSweep(
	read: MineRead | undefined,
	contacts: Readonly<Record<string, DeviceContact>>
): string[] {
	if (!read || read.installed.length >= LISTED_AT_MOST) {
		return [];
	}
	return orphanFills(
		read.installed.map((row) => row.installId),
		contacts
	);
}
