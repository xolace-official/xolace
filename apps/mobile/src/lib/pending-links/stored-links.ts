import type { KeptLink } from "./pending-link-model";

/** What the device stores for pending links. */
export interface Stored {
	/** By link kind's name. */
	kept: Readonly<Record<string, KeptLink>>;
	/** Play's install referrer was read on this install (Android). */
	referrerRead: boolean;
}

/** The kind stored at the top level before there were kinds: `GIFT_LINK.name`. */
const FIRST_KIND = "gift";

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
		promptDue: kept.promptDue === true,
		value: typeof kept.value === "string" ? kept.value : null,
	};
};

/**
 * What a device stored, checked field by field. Before link kinds, gifts kept
 * `code` and `promptDue` at the top level; they become the gift kind's, so a
 * code kept before the update still opens. `referrerRead` stays where it was,
 * so the referrer is never read twice, even by a rolled-back bundle.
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
	if ("code" in fields || "promptDue" in fields) {
		kept[FIRST_KIND] ??= {
			promptDue: fields.promptDue === true,
			value: typeof fields.code === "string" ? fields.code : null,
		};
	}
	return { kept, referrerRead: fields.referrerRead === true };
}
