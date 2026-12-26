import { useAuth } from "@clerk/expo";
import { captureException, captureMessage } from "@sentry/react-native";
import { useConvexAuth } from "convex/react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isClerkRefusal } from "@/lib/clerk-refusal";
import { useCantReachXolace } from "@/lib/connection/use-connection";
import { clearingWidget } from "@/lib/widgets/widget-store";
import { requestConvexReauth } from "./use-resilient-clerk-auth";

const DESYNC_GRACE_MS = 4000;

const MAX_REAUTH_ATTEMPTS = 2;

export function desyncRecovery(probe: {
	token: string | null;
	threw: boolean;
	attempt: number;
}): { action: "reauth" | "signout"; reason: string } {
	if (probe.token && probe.attempt < MAX_REAUTH_ATTEMPTS) {
		return {
			action: "reauth",
			reason: `Auth desync — token mintable past grace; forcing Convex re-auth (attempt ${probe.attempt + 1}/${MAX_REAUTH_ATTEMPTS})`,
		};
	}
	if (probe.token) {
		return {
			action: "signout",
			reason: `Auth desync — still desynced after ${MAX_REAUTH_ATTEMPTS} forced re-auths; signing out`,
		};
	}
	return {
		action: "signout",
		reason: probe.threw
			? "Auth desync — Clerk refused a token past grace; signing out"
			: "Auth desync — token unmintable past grace; signing out",
	};
}

/**
 * Mends Clerk and Convex disagreeing on whether someone is signed in, or signs them out. It waits
 * while Xolace can't be reached, and signs out only on Clerk's own answer (`isClerkRefusal`, or no
 * token) or once Convex has refused what Clerk gives after `MAX_REAUTH_ATTEMPTS` more tries.
 */
export function AuthSyncGuard() {
	const auth = useAuth();
	const { isSignedIn, getToken } = auth;
	const signOut = clearingWidget(auth.signOut);
	const { isAuthenticated, isLoading } = useConvexAuth();
	const cantReachXolace = useCantReachXolace();

	const getTokenNow = useEffectEvent(() => getToken());
	const signOutNow = useEffectEvent(() => signOut());

	const attemptRef = useRef(0);
	const [reauthTick, setReauthTick] = useState(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: reauthTick is the trigger: each forced re-auth, and each try Clerk didn't answer, starts a fresh grace period.
	// biome-ignore lint/plugin/no-unreasoned-effect: a grace timer that re-auths Convex, or signs out, when Clerk and Convex disagree.
	useEffect(() => {
		if (!isSignedIn || isAuthenticated) {
			attemptRef.current = 0;
			return;
		}
		if (isLoading || cantReachXolace) {
			return;
		}

		// The cleanup can't stop a timer that has already fired, so a callback still awaiting
		// the token checks this: by then Convex may have caught up, or Clerk signed out.
		let cancelled = false;
		const timer = setTimeout(async () => {
			let token: string | null = null;
			let threw = false;
			let refused = false;
			try {
				token = await getTokenNow();
			} catch (error) {
				threw = true;
				refused = isClerkRefusal(error);
			}
			if (cancelled) {
				return;
			}
			if (threw && !refused) {
				// No answer yet: asks again after another grace.
				setReauthTick((t) => t + 1);
				return;
			}

			const { action, reason } = desyncRecovery({
				attempt: attemptRef.current,
				threw,
				token,
			});
			if (action === "reauth") {
				captureMessage(reason, "warning");
				requestConvexReauth();
				attemptRef.current += 1;
				setReauthTick((t) => t + 1);
				return;
			}
			captureMessage(reason, "error");
			signOutNow().catch((err: unknown) => {
				captureException(err);
			});
		}, DESYNC_GRACE_MS);

		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [cantReachXolace, isLoading, isSignedIn, isAuthenticated, reauthTick]);

	return null;
}
