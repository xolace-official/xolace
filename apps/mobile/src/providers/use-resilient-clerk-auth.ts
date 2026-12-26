import { useAuth } from "@clerk/expo";
import { captureMessage } from "@sentry/react-native";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { isClerkRefusal } from "@/lib/clerk-refusal";

type ClerkGetToken = ReturnType<typeof useAuth>["getToken"];

const RETRY_WINDOW_MS = 6000;
const RETRY_DELAY_MS = 300;
/** Clerk's `getToken` has tried for minutes by itself by the time it fails for want of an answer. */
const UNANSWERED_DELAY_MS = 3000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** `ConvexProviderWithClerk` re-runs `setAuth` only on a `sessionId` change, so AuthSyncGuard
 * bumps this nonce folded into it. */
let reauthEpoch = 0;
const epochListeners = new Set<() => void>();
export const subscribeEpoch = (listener: () => void) => {
	epochListeners.add(listener);
	return () => {
		epochListeners.delete(listener);
	};
};
export const getReauthEpoch = () => reauthEpoch;

/** What a failed `getToken` left behind, for the Sentry message. */
function tokenErrorText(error: unknown): string {
	if (error instanceof Error) {
		return `${error.name}: ${error.message}`;
	}
	return error === null || error === undefined ? "null-token" : String(error);
}

export function requestConvexReauth() {
	reauthEpoch += 1;
	for (const listener of epochListeners) {
		listener();
	}
}

export const sessionIdWithEpoch = (
	sessionId: string | null | undefined,
	epoch: number
) => (epoch > 0 && sessionId ? `${sessionId}#${epoch}` : sessionId);

/**
 * Clerk's auth for Convex. Its `getToken` answers null, on which Convex drops the sign-in, only
 * once Clerk has nothing to give (`isClerkRefusal`, or no token). For want of an answer it goes on
 * trying instead: someone offline stays signed in, with what they had open.
 */
export function useResilientClerkAuth() {
	const auth = useAuth();
	const epoch = useSyncExternalStore(
		subscribeEpoch,
		getReauthEpoch,
		getReauthEpoch
	);
	const getTokenRef = useRef(auth.getToken);
	const isSignedInRef = useRef(auth.isSignedIn);
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps the refs that the async token retry loop reads on Clerk's latest auth.
	useEffect(() => {
		getTokenRef.current = auth.getToken;
		isSignedInRef.current = auth.isSignedIn;
	}, [auth.getToken, auth.isSignedIn]);

	const getToken = useCallback<ClerkGetToken>(async (options) => {
		const start = Date.now();
		let attempt = 0;
		let lastError: unknown = null;

		for (;;) {
			attempt += 1;
			try {
				// biome-ignore lint/performance/noAwaitInLoops: retries: each attempt waits for the last one to fail
				const token = await getTokenRef.current(options);
				if (token) {
					return token;
				}
				lastError = null;
			} catch (error) {
				lastError = error;
			}
			if (isSignedInRef.current !== true) {
				break;
			}
			if (lastError !== null && !isClerkRefusal(lastError)) {
				await sleep(UNANSWERED_DELAY_MS);
				continue;
			}
			if (Date.now() - start + RETRY_DELAY_MS >= RETRY_WINDOW_MS) {
				break;
			}
			await sleep(RETRY_DELAY_MS);
		}

		if (isSignedInRef.current === true) {
			const err = tokenErrorText(lastError);
			captureMessage(
				`Clerk getToken never minted after ${attempt} attempts in ${Date.now() - start}ms (skipCache:${options?.skipCache ?? false} err:${err})`,
				"error"
			);
		}
		return null;
	}, []);

	return {
		...auth,
		getToken,
		sessionId: sessionIdWithEpoch(auth.sessionId, epoch),
	};
}
