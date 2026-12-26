import { useAuth } from "@clerk/expo";
import { captureMessage } from "@sentry/react-native";
import {
	useCallback,
	useLayoutEffect,
	useRef,
	useSyncExternalStore,
} from "react";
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

/** A token Convex waits for. */
interface Wait {
	end: () => void;
	over: boolean;
}

/**
 * Asks Clerk until it gives a token, or has said for `RETRY_WINDOW_MS` that there is none. For
 * want of an answer it goes on, and the window starts over: what Clerk says first once it can be
 * reached again is given the same time to settle.
 */
async function askClerk(
	ask: () => Promise<string | null>,
	goesOn: () => boolean,
	skipCache: boolean
): Promise<string | null> {
	const start = Date.now();
	let attempt = 0;
	let emptySince: number | null = null;
	for (;;) {
		attempt += 1;
		let failure: unknown = null;
		try {
			// biome-ignore lint/performance/noAwaitInLoops: retries: each attempt waits for the last one to fail
			const token = await ask();
			if (token) {
				return token;
			}
		} catch (error) {
			failure = error;
		}
		if (!goesOn()) {
			return null;
		}
		if (failure !== null && !isClerkRefusal(failure)) {
			emptySince = null;
			await sleep(UNANSWERED_DELAY_MS);
		} else {
			emptySince ??= Date.now();
			if (Date.now() - emptySince + RETRY_DELAY_MS >= RETRY_WINDOW_MS) {
				captureMessage(
					`Clerk getToken never minted after ${attempt} attempts in ${Date.now() - start}ms (skipCache:${skipCache} err:${tokenErrorText(failure)})`,
					"error"
				);
				return null;
			}
			await sleep(RETRY_DELAY_MS);
		}
		if (!goesOn()) {
			return null;
		}
	}
}

/**
 * Clerk's auth for Convex. Its `getToken` answers null, on which Convex drops the sign-in, only
 * once Clerk has nothing to give (`isClerkRefusal`, or no token). For want of an answer it goes on
 * trying instead: someone offline stays signed in, with what they had open. It ends at once with
 * the session it was for: Convex may have stopped its socket until it is answered.
 */
export function useResilientClerkAuth() {
	const auth = useAuth();
	const epoch = useSyncExternalStore(
		subscribeEpoch,
		getReauthEpoch,
		getReauthEpoch
	);
	const sessionId = sessionIdWithEpoch(auth.sessionId, epoch);
	const getTokenRef = useRef(auth.getToken);
	const isSignedInRef = useRef(auth.isSignedIn);
	const waitsRef = useRef(new Set<Wait>());
	const startOverRef = useRef<boolean>(false);
	// Both are layout effects to come before Convex's `setAuth`, an effect further down the tree.
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps the refs that the async token retry loop reads on Clerk's latest auth.
	useLayoutEffect(() => {
		getTokenRef.current = auth.getToken;
		isSignedInRef.current = auth.isSignedIn;
	}, [auth.getToken, auth.isSignedIn]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: sessionId is the trigger: what was asked for another session ends.
	// biome-ignore lint/plugin/no-unreasoned-effect: ends what Convex still waits for when the session it was for does.
	useLayoutEffect(() => {
		// With the next session already here, Convex drops that answer, and leaves its socket
		// stopped. It starts it once it has asked twice, so its first question gets no token.
		startOverRef.current =
			waitsRef.current.size > 0 && auth.isSignedIn === true;
		for (const wait of waitsRef.current) {
			wait.end();
		}
		waitsRef.current.clear();
	}, [auth.isSignedIn, sessionId]);

	const getToken = useCallback<ClerkGetToken>((options) => {
		const skipCache = options?.skipCache ?? false;
		if (startOverRef.current && !skipCache) {
			startOverRef.current = false;
			return Promise.resolve(null);
		}
		return new Promise((resolve) => {
			const wait: Wait = {
				end: () => {
					wait.over = true;
					resolve(null);
				},
				over: false,
			};
			waitsRef.current.add(wait);
			askClerk(
				() => getTokenRef.current(options),
				() => !wait.over && isSignedInRef.current === true,
				skipCache
			).then((token) => {
				waitsRef.current.delete(wait);
				resolve(token);
			});
		});
	}, []);

	return { ...auth, getToken, sessionId };
}
