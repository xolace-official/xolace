import { useAuth, useClerk, useSignIn, useSignUp } from "@clerk/expo";
import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { dropLinkPrompts } from "@/lib/pending-links/link-prompts";
import { clearingWidget } from "@/lib/widgets/widget-store";
import { useAppStore } from "@/store/store";
import { runSignIn, type SeatHold } from "../sign-in-flow";
import { emailCodeSession } from "./email-code-session";
import { createTestHold } from "./test-hold";

export type E2ESignInState =
	| { phase: "signing" }
	| { phase: "signed-in" }
	| { phase: "failed"; message: string };

const describe = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

export interface E2ESignInOptions {
	/**
	 * Finish intake with canned answers, through the real `intake.v2.complete`,
	 * and land with no sheet asking for a gift's code.
	 */
	onboarded: boolean;
	/** Start the account over first (`testing.reset.resetMe`). */
	reset: boolean;
}

/** The name a test account gets when `onboarded` finishes its intake. */
const E2E_DISPLAY_NAME = "Agent";

/**
 * Signs `email` (a Clerk test address) in as soon as it mounts, through the same
 * `runSignIn` as the seat buttons, with its own seat hold (`test-hold.ts`), then
 * `users.getOrCreate`. The root guard then moves on to intake or the tabs by itself. With `reset`, the account is
 * detached first (`testing.reset.resetMe`, E2E_ENABLED deployments only), so the
 * sign-in lands as a brand-new user. Dev and E2E builds only (`e2e-access.ts`); no
 * analytics, since these are test accounts. It lands with no prompt for a link.
 */
export function useE2ESignIn(
	email: string,
	{ reset, onboarded }: E2ESignInOptions
): {
	state: E2ESignInState;
	retry: () => void;
} {
	const { signIn: clerkSignIn } = useSignIn();
	const { signUp } = useSignUp();
	const { setActive } = useClerk();
	const auth = useAuth();
	const { isLoaded, isSignedIn } = auth;
	const signOut = clearingWidget(auth.signOut);
	const getOrCreate = useMutation(api.users.getOrCreate);
	const resetMe = useMutation(api.testing.reset.resetMe);
	const completeIntake = useMutation(api.intake.v2.complete);
	const setSeatHeld = useAppStore((s) => s.setSeatHeld);
	const setAccountPending = useAppStore((s) => s.setAccountPending);
	const hold = useRef<SeatHold | null>(null);
	const [state, setState] = useState<E2ESignInState>({ phase: "signing" });
	const [attempt, setAttempt] = useState(0);
	// One sign-in per attempt, even when an effect runs twice (Strict Mode).
	const started = useRef<string | null>(null);

	// biome-ignore lint/plugin/no-unreasoned-effect: creates the e2e sign-in's seat hold and disposes it on unmount.
	useEffect(() => {
		const seat = createTestHold({ setAccountPending, setSeatHeld });
		hold.current = seat;
		return () => seat.dispose();
	}, [setAccountPending, setSeatHeld]);

	// Runs once per attempt: `started` skips a re-run with the same key.
	// biome-ignore lint/correctness/useExhaustiveDependencies: one sign-in per attempt; the Clerk and Convex callables are read as they are when it starts, not re-run on each new identity.
	// biome-ignore lint/plugin/no-unreasoned-effect: runs the e2e sign-in (Clerk, Convex) once per attempt.
	useEffect(() => {
		const seat = hold.current;
		const key = `${attempt}:${email}:${reset}:${onboarded}`;
		if (!(seat && isLoaded) || started.current === key) {
			return;
		}
		started.current = key;
		setState({ phase: "signing" });
		const signIn = async () => {
			if (isSignedIn) {
				// Hold first run up across the sign-out. Without it the gate passes
				// through "loading", the root drops the Stack and this screen with it,
				// and the sign-in carries on with a disposed seat hold.
				seat.begin();
				await signOut();
			}
			return runSignIn("email", {
				failed: (_, error) =>
					setState({ message: describe(error), phase: "failed" }),
				getOrCreate: async (args) => {
					if (reset) {
						await resetMe({});
					}
					const userId = await getOrCreate(args);
					if (onboarded) {
						await completeIntake({ displayName: E2E_DISPLAY_NAME });
					}
					// No flow expects "Got a kit link?" on a fresh simulator.
					dropLinkPrompts();
					return userId;
				},
				hold: seat,
				isSignedIn: () => false,
				signedIn: () => undefined,
				signOut,
				start: async () => ({
					createdSessionId: await emailCodeSession(email, {
						// Thrown away at once: later sign-ins use the email code. Clerk caps
						// passwords at 72 characters; the suffix covers any strength rule.
						newPassword: () => `${randomUUID()}-Aa1!`,
						signIn: clerkSignIn,
						signUp,
					}),
					setActive,
				}),
			});
		};
		signIn()
			.then((outcome) => {
				if (outcome === "signed-in") {
					// No seated moment to wait for: let the guard move on now.
					seat.release();
					setState({ phase: "signed-in" });
				} else if (outcome === "cancelled") {
					seat.release();
					setState({ message: "Sign-in was cancelled.", phase: "failed" });
				}
			})
			.catch((error: unknown) => {
				seat.release();
				setState({ message: describe(error), phase: "failed" });
			});
	}, [attempt, email, reset, onboarded, isLoaded]);

	return { retry: () => setAttempt((n) => n + 1), state };
}
