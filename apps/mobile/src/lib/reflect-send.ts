import { useSyncExternalStore } from "react";
import {
	announceDraftChange,
	clearReflectDraft,
	isBegun,
	onDraftChanged,
	readReflectDraft,
} from "./reflect-draft";

/**
 * Whose words are on their way. Offline, Convex keeps a send in memory until it can go,
 * long after Reflect has closed. So this is only in memory too: if the app is killed
 * first, the send dies with it and the saved draft is a draft again.
 */
const onTheirWay = new Map<string, Promise<void>>();

/** This account's send, until the server answers. */
export const sendOnItsWay = (
	userId: string | null | undefined
): Promise<void> | undefined => (userId ? onTheirWay.get(userId) : undefined);

/** Sends the saved draft. It stops being one now, and is one again if the send fails. */
export function sendReflectDraft(
	userId: string | null | undefined,
	send: () => Promise<void>
): Promise<void> {
	if (!userId) {
		return send();
	}
	const going = (async () => {
		try {
			await send();
			// By now the draft kept may be the next account's.
			if (readReflectDraft(userId)) {
				clearReflectDraft();
			}
		} finally {
			onTheirWay.delete(userId);
			announceDraftChange();
		}
	})();
	onTheirWay.set(userId, going);
	announceDraftChange();
	return going;
}

/** Whether this account has unsent words or feeling words waiting. Never the words. */
export function useDraftWaiting(userId: string | null | undefined): boolean {
	return useSyncExternalStore(onDraftChanged, () => {
		const draft = readReflectDraft(userId);
		return draft !== null && isBegun(draft) && !sendOnItsWay(userId);
	});
}
