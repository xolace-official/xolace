import { noteFreshSignIn } from "@/lib/fresh-sign-in";
import { isCancellation } from "./sign-in-errors";

export type AuthProvider = "apple" | "google";
/** Every way `runSignIn` can sign in: the two seat buttons, plus the email code
 * that only the dev/E2E test sign-in uses (`e2e/`). */
export type SignInProvider = AuthProvider | "email";
export type SignInOutcome = "signed-in" | "cancelled" | "failed";

const HOLD_MS = 8000;
const SIGN_OUT_LIMIT_MS = 10_000;

type Cancel = () => void;

export interface HoldDeps {
	schedule: (run: () => void, ms: number) => Cancel;
	setAccountPending: (pending: boolean) => void;
	setSeatHeld: (held: boolean) => void;
}

export interface SeatHold {
	accountSettled: () => void;
	appState: (state: string) => void;
	begin: () => void;
	dispose: () => void;
	release: () => void;
}

let latestAttempt = 0;

export function createSeatHold(deps: HoldDeps): SeatHold {
	let cancelHold: Cancel | null = null;
	let disposed = false;
	let attempt = 0;

	const clearHold = () => {
		cancelHold?.();
		cancelHold = null;
	};
	const letGo = () => {
		clearHold();
		deps.setSeatHeld(false);
	};
	const settle = (id: number) => {
		if (id !== 0 && id === latestAttempt) {
			deps.setAccountPending(false);
		}
	};

	return {
		accountSettled: () => settle(attempt),
		appState: (state) => {
			if (state === "background" && !disposed) {
				letGo();
			}
		},
		begin: () => {
			if (disposed) {
				return;
			}
			latestAttempt += 1;
			attempt = latestAttempt;
			const id = attempt;
			clearHold();
			deps.setSeatHeld(true);
			deps.setAccountPending(true);
			cancelHold = deps.schedule(letGo, HOLD_MS);
			deps.schedule(() => settle(id), HOLD_MS);
		},
		dispose: () => {
			if (!disposed) {
				letGo();
				disposed = true;
			}
		},
		release: () => {
			if (!disposed) {
				letGo();
			}
		},
	};
}

interface ClerkFlow {
	createdSessionId?: string | null;
	setActive?: ((params: { session: string }) => Promise<void>) | null;
	signUp?: { createdUserId?: string | null } | null;
}

export interface SignInDeps<P extends SignInProvider = AuthProvider> {
	failed: (provider: P, error: unknown) => void;
	getOrCreate: (args: {
		authProvider: P;
		authProviderAccountId: string;
	}) => Promise<unknown>;
	hold: SeatHold;
	isSignedIn: () => boolean;
	signedIn: (provider: P, isNewUser: boolean) => void;
	signOut: () => Promise<unknown>;
	start: (provider: P) => Promise<ClerkFlow>;
}

/**
 * `signOut`, for as long as a tap on a seat button may wait. It goes on until Clerk's server has
 * it (`signOutFully`), however late, and a sheet mustn't open by itself then.
 */
async function signOutInTime(signOut: () => Promise<unknown>): Promise<void> {
	let limit: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([
			signOut(),
			new Promise((_, reject) => {
				limit = setTimeout(
					() => reject(new Error("Clerk didn't sign the old session out")),
					SIGN_OUT_LIMIT_MS
				);
			}),
		]);
	} finally {
		clearTimeout(limit);
	}
}

export async function runSignIn<P extends SignInProvider>(
	provider: P,
	deps: SignInDeps<P>
): Promise<SignInOutcome> {
	try {
		// A stale Clerk session (never validated by Convex) makes the SSO flow throw
		// "You're already signed in". Clear it first.
		if (deps.isSignedIn()) {
			await signOutInTime(deps.signOut);
		}
		const { createdSessionId, setActive, signUp } = await deps.start(provider);
		if (!(createdSessionId && setActive)) {
			return "cancelled";
		}
		deps.hold.begin();
		await setActive({ session: createdSessionId });
		noteFreshSignIn();
		try {
			await deps.getOrCreate({
				authProvider: provider,
				authProviderAccountId: signUp?.createdUserId ?? `${provider}-user`,
			});
		} finally {
			deps.hold.accountSettled();
		}
		deps.signedIn(provider, !!signUp?.createdUserId);
		return "signed-in";
	} catch (error: unknown) {
		deps.hold.release();
		if (isCancellation(error)) {
			return "cancelled";
		}
		deps.failed(provider, error);
		return "failed";
	}
}
