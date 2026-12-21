import type { InstalledKit } from "../kit-page-model";

/**
 * The phone contacts this phone keeps for kits' reach out slots, matched to
 * what the server says each slot holds (#1235). Pure: no React, no storage.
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

type InstalledTool = InstalledKit["tools"][number];

/** The key a device fill is kept under: one install's one item. */
export const deviceFillKey = (installId: string, itemKey: string) =>
	`${installId}:${itemKey}`;

/**
 * Whether the server's fill for this item is this phone's own: filled on a
 * device, with the random key this install of the app made. A fill from
 * another phone, or one with no key, isn't.
 */
function isThisPhones(tool: InstalledTool, deviceKey: string | null) {
	const fill = tool.reachOut;
	return (
		fill?.kind === "on_device" &&
		deviceKey !== null &&
		fill.deviceKey === deviceKey
	);
}

/**
 * One installed kit's fills, out of every fill this phone keeps: only those
 * the server still says this phone made. Another phone's later pick, or a
 * person, hides what this one kept.
 */
export function fillsFor(
	installed: InstalledKit | null,
	all: Readonly<Record<string, DeviceContact>>,
	deviceKey: string | null
): DeviceFills {
	if (!installed) {
		return {};
	}
	const fills: Record<string, DeviceContact> = {};
	for (const tool of installed.tools) {
		const kept = all[deviceFillKey(installed.installId, tool.itemKey)];
		if (kept && isThisPhones(tool, deviceKey)) {
			fills[tool.itemKey] = kept;
		}
	}
	return fills;
}

/**
 * The contacts this phone keeps for one installed kit that are no longer its
 * fill (another phone refilled the slot, a person took it, the item went):
 * their keys, for the phone to drop.
 */
export function staleFills(
	installed: InstalledKit,
	all: Readonly<Record<string, DeviceContact>>,
	deviceKey: string | null
): string[] {
	const mine = new Set(
		installed.tools
			.filter((tool) => isThisPhones(tool, deviceKey))
			.map((tool) => deviceFillKey(installed.installId, tool.itemKey))
	);
	return installFills(installed.installId, all).filter((key) => !mine.has(key));
}

/** Every contact this phone keeps for one install, by key: what goes when they remove the kit. */
export function installFills(
	installId: string,
	all: Readonly<Record<string, DeviceContact>>
): string[] {
	const prefix = deviceFillKey(installId, "");
	return Object.keys(all).filter((key) => key.startsWith(prefix));
}

/**
 * Contacts this phone keeps for installs no longer in Your kits (removed here
 * with no reply, from another phone, or taken down), by key. `installIds` must
 * be every install they hold: never call this on a partial list.
 */
export function orphanFills(
	installIds: readonly string[],
	all: Readonly<Record<string, DeviceContact>>
): string[] {
	const held = new Set(installIds.map((id) => deviceFillKey(id, "")));
	return Object.keys(all).filter(
		(key) => !held.has(key.slice(0, key.indexOf(":") + 1))
	);
}
