export const ROOT_GROUPS = [
	"(first-run)",
	"(intake)",
	"(protected)",
	"(cant-reach)",
	"(update-required)",
] as const;

export type RootGroup = (typeof ROOT_GROUPS)[number];

export interface RootGateInput {
	authenticated: boolean;
	authLoading: boolean;
	/** The connection model's `cantReachXolace` flag. */
	cantReachXolace: boolean;
	/** Clerk has someone signed in on this phone, whether or not Convex could confirm it. */
	clerkSignedIn: boolean;
	onboardingComplete: boolean | undefined;
	/** Crisis resources opened from the can't-reach message are on screen. */
	readingHelp: boolean;
	/** Crisis resources opened from "Update to continue" are on screen. */
	readingUpdateHelp: boolean;
	seatHeld: boolean;
	/** This app is below its store's minimum supported version (`useRequiredUpdate`). */
	updateRequired: boolean;
}

export type RootGate = "loading" | RootGroup;

/**
 * Which group is open, before the connection is taken into account but for one thing: someone
 * Clerk has signed in is no stranger because Convex couldn't be reached to confirm it.
 */
function settledGate({
	authLoading,
	authenticated,
	cantReachXolace,
	clerkSignedIn,
	onboardingComplete,
	seatHeld,
}: RootGateInput): RootGate {
	if (seatHeld && !(authenticated && onboardingComplete === true)) {
		return "(first-run)";
	}
	if (authLoading) {
		return "loading";
	}
	if (!authenticated) {
		return clerkSignedIn && cantReachXolace ? "loading" : "(first-run)";
	}
	if (onboardingComplete === undefined) {
		return "loading";
	}
	return onboardingComplete ? "(protected)" : "(intake)";
}

/**
 * The one group open at the root. Still loading while Xolace can't be reached (an offline cold
 * start: Convex can't confirm the token) opens `(cant-reach)`, the end-of-loading message with
 * its way to crisis resources, instead of a spinner that never stops. Once someone has opened
 * crisis resources from it, the gate waits for them to come back to the message before it moves
 * on, so a returning connection never pulls a crisis line out from under them.
 *
 * An app below its store's minimum supported version opens `(update-required)` over every other
 * group, signed in or out: "Update to continue" with its own way to crisis resources. Like the
 * can't-reach message, it stays open while someone reads those, even once the update is no longer
 * required (the minimum cleared, or the store not having it yet).
 */
export function rootGate(input: RootGateInput): RootGate {
	if (input.readingHelp) {
		return "(cant-reach)";
	}
	if (input.updateRequired || input.readingUpdateHelp) {
		return "(update-required)";
	}
	const gate = settledGate(input);
	return gate === "loading" && input.cantReachXolace ? "(cant-reach)" : gate;
}

export const isGroupOpen = (gate: RootGate, group: RootGroup) => gate === group;
