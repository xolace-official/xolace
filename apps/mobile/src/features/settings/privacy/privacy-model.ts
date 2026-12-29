import { retentionShortens } from "@xolace/backend/shared";
import type { PlusStatus } from "@/features/purchases/plus-status";
import {
	APP_LOCK_TIMEOUTS,
	PRIVACY_COPY as C,
	DELETE_COPY,
	type DeleteSheetCopy,
	RETENTION,
	type Retention,
	type SheetKind,
} from "@/features/settings/privacy/copy";
import type { LockTimeout } from "@/lib/lock-timeouts";

const retentionById = (id: Retention) =>
	RETENTION.find((r) => r.id === id) ?? RETENTION[0];

export const sheetKind = (raw: string | string[] | undefined): SheetKind =>
	raw === "account" ? "account" : "data";

export const memoryOn = (personalMemoryEnabled: boolean | undefined) =>
	personalMemoryEnabled !== false;

/** The memory section's note; while they hold any kit it says kits stay with memory off. */
export const memoryNote = (holdsKits: boolean) =>
	holdsKits ? `${C.memoryNote} ${C.memoryKitsNote}` : C.memoryNote;

/**
 * "Suggest from my kits" (#1251), once they hold one: on unless turned off, and
 * nothing to switch while memory is off, since offers need it.
 */
export const suggestSection = ({
	holdsKits,
	memory,
	suggest,
}: {
	holdsKits: boolean;
	memory: boolean;
	suggest: boolean;
}) =>
	holdsKits
		? {
				disabled: !memory,
				note: memory ? C.suggestNote : C.suggestMemoryOff,
				on: memory && suggest,
			}
		: null;

export function retentionPick(
	from: Retention,
	to: Retention
): "none" | "save" | "count" {
	if (from === to) {
		return "none";
	}
	return retentionShortens(from, to) ? "count" : "save";
}

export interface PastRetention {
	capped: boolean;
	count: number;
}

export const askAfterCount = (past: PastRetention) =>
	past.capped || past.count > 0;

export function retentionAlert(pending: Retention, past: PastRetention) {
	const count = past.capped ? C.alert.capped(past.count) : String(past.count);
	return {
		body: C.alert.body(count),
		title: C.alert.title(retentionById(pending).ago),
	};
}

export const shownRetention = (stored: Retention, pending: Retention | null) =>
	pending ?? stored;

export function keepCard({
	retention,
	memory,
	share,
}: {
	retention: Retention;
	memory: boolean;
	share: boolean;
}) {
	const sessions = retentionById(retention).line;
	return {
		a11y: C.a11y(sessions, memory, share),
		memory: memory ? C.memoryOn : C.memoryOff,
		never: C.never,
		sessions,
		share: share ? C.shareOn : C.shareOff,
	};
}

export const deletionAlreadyRequested = (code: string | undefined) =>
	code === "account_inactive";

/** What of theirs is with the team, by "Kits you made": one at a time. */
export type KitWaiting = keyof typeof DELETE_COPY.kitWaiting;

const WAITING: Record<string, KitWaiting | undefined> = {
	appeal: "appeal",
	in_review: "review",
	update_in_review: "review",
};

export const kitWaiting = (
	made: readonly { state: string }[] | null | undefined
): KitWaiting | null =>
	made?.map(({ state }) => WAITING[state]).find(Boolean) ?? null;

/**
 * Whether to say the team may have a record of a kit of theirs: whenever kits
 * are on, with "if" in the line. The kits they have now can't tell, since the
 * record outlives a data wipe and the kit leaves their list with it.
 */
export const kitRecord = (made: readonly unknown[] | null | undefined) =>
	Array.isArray(made);

const chatStays = (kind: SheetKind, banned: boolean | undefined) => {
	const { account, data, dataOwn } = DELETE_COPY.chat;
	if (kind === "account") {
		return account;
	}
	return banned ? data : `${data} ${dataOwn}`;
};

export function deleteSheet(
	kind: SheetKind,
	plus: PlusStatus,
	os: "ios" | "android",
	{
		banned,
		chat,
		kits,
	}: {
		banned?: boolean;
		chat: boolean;
		kits: { record: boolean; waiting: KitWaiting | null };
	} = { chat: false, kits: { record: false, waiting: null } }
): DeleteSheetCopy {
	const sheet = DELETE_COPY.sheets[kind];
	const goes =
		kind === "data" && kits.waiting
			? [DELETE_COPY.kitWaiting[kits.waiting]]
			: [];
	const stays = [
		...(chat ? [chatStays(kind, banned)] : []),
		...(kits.record ? [DELETE_COPY.kitRecord] : []),
		...(kind === "account" && plus !== "free"
			? [DELETE_COPY.plusBilling[os]]
			: []),
	];
	return {
		...sheet,
		goes: [...sheet.goes, ...goes],
		lead: chat && kind === "data" ? DELETE_COPY.chat.lead : sheet.lead,
		stays: [...sheet.stays, ...stays],
	};
}

/**
 * The App lock section: the switch (off can't start without a phone passcode, on can
 * always be turned off), its note, and the timeout picker, shown only while on (#1138).
 */
export function appLockSection({
	on,
	available,
	timeout,
}: {
	on: boolean;
	available: boolean | null;
	timeout: LockTimeout;
}) {
	// The 1-minute default, should a stored id ever not be one of the five.
	const chosen =
		APP_LOCK_TIMEOUTS.find((t) => t.id === timeout) ?? APP_LOCK_TIMEOUTS[1];
	return {
		note:
			!on && available === false
				? C.appLockUnavailable
				: C.appLockNote(chosen.away),
		switchDisabled: !on && available !== true,
		timeouts: on
			? APP_LOCK_TIMEOUTS.map(({ id, label }) => ({
					checked: id === timeout,
					id,
					label,
				}))
			: null,
	};
}
