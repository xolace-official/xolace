import { useAuth } from "@clerk/expo";
import { captureException } from "@sentry/react-native";
import type { Doc } from "@xolace/backend/dataModel";
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";

type Opening = NonNullable<Doc<"sessions">["opening"]>;

/** The opening some words are written under, and which pick was waiting by then. */
export interface HeldOpening {
	opening: Opening;
	pickedAt?: number;
}

/** What someone has begun: their words, and the feeling words they picked. */
export interface Draft {
	picks: readonly string[];
	text: string;
}

export const isBegun = ({ picks, text }: Draft): boolean =>
	picks.length > 0 || text.trim().length > 0;

/** Drafts saved by an older app have no opening, and no picks. */
interface StoredDraft extends Partial<HeldOpening> {
	picks?: string[];
	savedAt: number;
	text: string;
	userId: string;
}

const KEY = "xolace-reflect-draft";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const WRITE_DEBOUNCE_MS = 1000;

function read(): StoredDraft | null {
	try {
		const raw = zustandJSONStorage.getItem(KEY);
		return raw ? (JSON.parse(raw) as StoredDraft) : null;
	} catch {
		return null;
	}
}

export function readReflectDraft(
	userId: string | null | undefined
): (StoredDraft & Draft) | null {
	const draft = read();
	if (!(draft && userId) || draft.userId !== userId) {
		return null;
	}
	return Date.now() - draft.savedAt < MAX_AGE_MS
		? { ...draft, picks: draft.picks ?? [] }
		: null;
}

const changeListeners = new Set<() => void>();
const announceChange = () => {
	for (const listener of changeListeners) {
		listener();
	}
};

/** Calls back when a draft is saved or cleared, and when the one kept grows too old. */
function onDraftChanged(listener: () => void) {
	let expiry: ReturnType<typeof setTimeout> | undefined;
	const awaitExpiry = () => {
		clearTimeout(expiry);
		const draft = read();
		if (draft) {
			expiry = setTimeout(listener, draft.savedAt + MAX_AGE_MS - Date.now());
		}
	};
	const changed = () => {
		awaitExpiry();
		listener();
	};
	awaitExpiry();
	changeListeners.add(changed);
	return () => {
		clearTimeout(expiry);
		changeListeners.delete(changed);
	};
}

/** Whether this account has unsent words or feeling words waiting. Never the words. */
export function useDraftWaiting(userId: string | null | undefined): boolean {
	return useSyncExternalStore(onDraftChanged, () => {
		const draft = readReflectDraft(userId);
		return draft !== null && isBegun(draft);
	});
}

let pendingWrite: ReturnType<typeof setTimeout> | undefined;
let pendingSave: (() => void) | undefined;
const wipeListeners = new Set<() => void>();

/** Saves a draft still waiting for its write, so a send that is cut short can't lose it. */
export function flushReflectDraft() {
	pendingSave?.();
}

export function clearReflectDraft(): Promise<void> {
	clearTimeout(pendingWrite);
	pendingWrite = undefined;
	pendingSave = undefined;
	// A failed remove leaves the text on disk until it expires (MAX_AGE_MS), so a
	// wipe or a sent reflection could come back: reported, without the draft.
	const cleared = zustandJSONStorage.removeItem(KEY).catch((error: unknown) => {
		captureException(error);
	});
	announceChange();
	return cleared;
}

export function wipeReflectDraft(): Promise<void> {
	const cleared = clearReflectDraft();
	for (const listener of wipeListeners) {
		listener();
	}
	return cleared;
}

export function onReflectDraftWiped(listener: () => void) {
	wipeListeners.add(listener);
	return () => {
		wipeListeners.delete(listener);
	};
}

export function usePersistReflectDraft(
	userId: string | null | undefined,
	{ picks, text }: Draft,
	held: HeldOpening | null,
	/** The words are still a draft: not sent, whatever is on screen. */
	unsent: boolean
) {
	// biome-ignore lint/plugin/no-unreasoned-effect: saves a draft still waiting for its write (device storage) on unmount.
	useEffect(() => flushReflectDraft, []);
	// biome-ignore lint/plugin/no-unreasoned-effect: saves the draft (device storage) after a pause, or when the app leaves the foreground (AppState).
	useEffect(() => {
		if (!(unsent && userId)) {
			return;
		}
		if (!isBegun({ picks, text })) {
			clearReflectDraft();
			return;
		}
		const save = () => {
			clearTimeout(timer);
			pendingWrite = undefined;
			pendingSave = undefined;
			const draft: StoredDraft = {
				...held,
				picks: [...picks],
				savedAt: Date.now(),
				text,
				userId,
			};
			zustandJSONStorage.setItem(KEY, JSON.stringify(draft)).catch(() => {
				// Best effort: an unsaved draft only loses the restore after a kill.
			});
			announceChange();
		};
		const timer = setTimeout(save, WRITE_DEBOUNCE_MS);
		pendingWrite = timer;
		pendingSave = save;
		const sub = AppState.addEventListener("change", (next) => {
			if (next !== "active" && pendingWrite === timer) {
				save();
			}
		});
		return () => {
			clearTimeout(timer);
			if (pendingWrite === timer) {
				pendingWrite = undefined;
				pendingSave = undefined;
			}
			sub.remove();
		};
	}, [userId, text, picks, held, unsent]);
}

export function ReflectDraftGuard() {
	const { isLoaded, userId } = useAuth();
	// biome-ignore lint/plugin/no-unreasoned-effect: clears another account's draft (device storage) once Clerk has loaded.
	useEffect(() => {
		if (!isLoaded) {
			return;
		}
		const draft = read();
		if (draft && draft.userId !== userId) {
			clearReflectDraft();
		}
	}, [isLoaded, userId]);
	return null;
}
