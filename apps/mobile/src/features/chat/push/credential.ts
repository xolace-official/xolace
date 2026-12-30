import { applicationId } from "expo-application";
import {
	AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
	deleteItemAsync,
	getItemAsync,
	type SecureStoreOptions,
	setItemAsync,
} from "expo-secure-store";
import { Platform } from "react-native";
import { wasRegisteredUnder } from "@/lib/push-registration";

/**
 * What this phone's push code shows Xolace for itself (`convex/chat/pushRoutes.ts`), kept where it
 * can read it while the app is closed. **Store builds' native code reads this**, so an update over
 * the air may add to it but never move or rename it:
 * - iOS: the generic password of the App Group's access group (`app.config.ts`), service
 *   `xolace.chat-push:no-auth`, account `xolace.chat-push`;
 * - Android: `xolace.chat-push-xolace.chat-push` in the `SecureStore` shared preferences, encrypted
 *   by the key store's `AES/GCM/NoPadding:xolace.chat-push:keystoreUnauthenticated`.
 *
 * It is the JSON of `Kept`. Native code reads `credential`, `owner` and `url`, and deletes the whole of
 * it when Xolace answers 401: the app then asks for another.
 */
export interface Kept {
	credential: string;
	/** By this phone's clock. */
	issuedAt: number;
	/** The Clerk user it speaks for. */
	owner: string;
	/** What the phone was registered under. */
	pushToken: string;
	/** Where its routes are. */
	url: string;
}

const NAME = "xolace.chat-push";
const where = (): SecureStoreOptions => ({
	accessGroup: Platform.OS === "ios" ? `group.${applicationId}` : undefined,
	// While the phone is locked too, and never on another one restored from its backup.
	keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
	keychainService: NAME,
});

/** Writes and deletes one at a time, in the order they were asked for. It never rejects. */
let settled: Promise<unknown> = Promise.resolve();
function next(step: () => Promise<void>): Promise<void> {
	const done = settled.then(step);
	settled = done.catch(() => undefined);
	return done;
}

/** Rejects before an iPhone is first unlocked after a restart: what is kept is still good. */
export async function keptCredential(): Promise<Kept | null> {
	let saved: string | null;
	try {
		saved = await getItemAsync(NAME, where());
	} catch (error) {
		// Android can't run the app that early: there it is lost, and another takes its place.
		if (Platform.OS === "ios") {
			throw error;
		}
		return null;
	}
	try {
		const kept: unknown = JSON.parse(saved ?? "null");
		return isKept(kept) ? kept : null;
	} catch {
		return null;
	}
}

const isKept = (value: unknown): value is Kept =>
	typeof value === "object" &&
	value !== null &&
	"issuedAt" in value &&
	typeof value.issuedAt === "number" &&
	["credential", "owner", "pushToken", "url"].every(
		(field) => typeof (value as Record<string, unknown>)[field] === "string"
	);

/** Keeps it if it is still wanted by then: whoever it is for may have left since they asked. */
export const keepCredential = (kept: Kept, isWanted: () => boolean) =>
	next(async () => {
		if (isWanted()) {
			await setItemAsync(NAME, JSON.stringify(kept), where());
		}
	});

export const forgetCredential = () =>
	next(() => deleteItemAsync(NAME, where()));

/**
 * As their chats open. One of someone whose sign-out this phone never saw is deleted. Theirs says
 * what the phone is registered under: with notifications off this run doesn't register it, but
 * signing out still has to take it back.
 */
export function takeUpCredential(owner: string): Promise<void> {
	wasRegisteredUnder(undefined);
	return next(async () => {
		const kept = await keptCredential();
		if (kept?.owner === owner) {
			wasRegisteredUnder(kept.pushToken);
		} else if (kept) {
			await deleteItemAsync(NAME, where());
		}
	});
}
