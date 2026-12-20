import { isLinkOrigin, type KeptLink } from "./pending-link-model";

/** What the device stores for pending links. */
export interface Stored {
	/** Play's install referrer was read on this install (Android), for every kind. */
	installReferrerRead: boolean;
	/** By link kind's name. */
	kept: Readonly<Partial<Record<string, KeptLink>>>;
}

/** The kind stored at the top level before there were kinds: `GIFT_LINK.name`. */
const FIRST_KIND = "gift";

/** What bundles from before link kinds read: the gift kind, at the top level. */
interface GiftsOnly {
	code: string | null;
	promptDue: boolean;
	/** The referrer was read, or a newer gift came first: they never read it again. */
	referrerRead: boolean;
}

/**
 * What the device writes: the kinds, plus the gift kind at the top level as
 * bundles from before link kinds read it, so an OTA rollback still finds a
 * waiting gift code and the after-onboarding prompt.
 */
export function storedForEveryBundle(state: Stored): Stored & GiftsOnly {
	const gift = state.kept[FIRST_KIND];
	return {
		...state,
		code: gift?.value ?? null,
		promptDue: gift?.promptDue ?? false,
		referrerRead:
			state.installReferrerRead || (gift?.newerThanReferrer ?? false),
	};
}

const record = (value: unknown): Record<string, unknown> | undefined =>
	typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: undefined;

const validKept = (value: unknown): KeptLink | undefined => {
	const kept = record(value);
	if (kept === undefined) {
		return;
	}
	return {
		newerThanReferrer: kept.newerThanReferrer === true,
		origin: isLinkOrigin(kept.origin) ? kept.origin : "link",
		promptDue: kept.promptDue === true,
		value: typeof kept.value === "string" ? kept.value : null,
	};
};

/**
 * What a device stored, checked field by field. Before link kinds, gifts kept
 * `code`, `promptDue` and `referrerRead` at the top level; they become the gift
 * kind's, so a code kept before the update still opens, and an install whose
 * referrer counted as read never reads it again.
 */
export function validStored(stored: unknown): Partial<Stored> {
	const fields = record(stored);
	if (fields === undefined) {
		return {};
	}
	const kept: Record<string, KeptLink> = {};
	for (const [kind, value] of Object.entries(record(fields.kept) ?? {})) {
		const valid = validKept(value);
		if (valid) {
			kept[kind] = valid;
		}
	}
	// Gifts-only data, or written by a rolled-back bundle (which drops `kept`).
	if ("code" in fields || "promptDue" in fields) {
		kept[FIRST_KIND] ??= {
			newerThanReferrer: false,
			origin: "link",
			promptDue: fields.promptDue === true,
			value: typeof fields.code === "string" ? fields.code : null,
		};
	}
	const installReferrerRead =
		typeof fields.installReferrerRead === "boolean"
			? fields.installReferrerRead
			: fields.referrerRead === true;
	return { installReferrerRead, kept };
}
