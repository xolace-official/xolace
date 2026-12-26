import { create } from "zustand";
import { isClerkRefusal } from "./clerk-refusal";

const AGAIN_AFTER_MS = 3000;

const useUnderWay = create(() => 0);

/**
 * Someone is being signed out. What a sign-out deletes goes now, not once Clerk says they are
 * gone: it forgets them in memory before it asks its server, so when that fails it says neither.
 */
export const useSigningOut = () => useUnderWay() > 0;

/**
 * Signs out, and goes on until Clerk's server has it. A sign-out that failed halfway would leave
 * the app with nobody signed in or out, and the next start with the same person signed in again.
 * It rejects only if Clerk refuses.
 */
export async function signOutFully<T>(signOut: () => Promise<T>): Promise<T> {
	useUnderWay.setState((count) => count + 1, true);
	try {
		for (;;) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: each try waits for the last one to fail.
				return await signOut();
			} catch (error) {
				if (isClerkRefusal(error)) {
					throw error;
				}
			}
			await new Promise((resolve) => setTimeout(resolve, AGAIN_AFTER_MS));
		}
	} finally {
		useUnderWay.setState((count) => count - 1, true);
	}
}
