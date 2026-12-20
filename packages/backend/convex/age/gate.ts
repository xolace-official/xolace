import { ConvexError } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import { type AgeSubject, effectiveAgeStatus } from "./status";

type WhenUnknown = "ask" | "allow";

export async function requireAdult(
	ctx: QueryCtx,
	subject: AgeSubject,
	whenUnknown: WhenUnknown,
	now: number
): Promise<void> {
	const status = await effectiveAgeStatus(ctx, subject, now);
	if (status === "13_17" || status === "under_13") {
		throw new ConvexError({ code: "age_restricted", status });
	}
	if (status === "unknown" && whenUnknown === "ask") {
		throw new ConvexError({ code: "age_required" });
	}
}

// DEPRECATED(remove-after: app >= 1.15.0): an old binary (no `clientVersion`)
// has no date-of-birth step, so refusing it would only show an error the user
// can't act on; it passes as before the gate. Return "ask" for everyone once
// 1.15.0 is the minimum supported version.
export function seekerWhenUnknown(
	clientVersion: string | undefined
): WhenUnknown {
	return clientVersion === undefined ? "allow" : "ask";
}
