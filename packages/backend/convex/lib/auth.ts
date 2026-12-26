import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { ERROR_CODES } from "./shared";

export async function requireSignedIn(ctx: QueryCtx | MutationCtx) {
	const identity = await ctx.auth.getUserIdentity();
	if (!identity) {
		throw new ConvexError({
			code: ERROR_CODES.notAuthenticated,
			message: "Not authenticated",
		});
	}
	return identity;
}

export async function requireAuth(ctx: QueryCtx | MutationCtx) {
	const identity = await requireSignedIn(ctx);

	const user = await ctx.db
		.query("users")
		.withIndex("by_token", (q) =>
			q.eq("tokenIdentifier", identity.tokenIdentifier)
		)
		.unique();

	if (!user) {
		throw new ConvexError({
			code: ERROR_CODES.userNotFound,
			message: "User not found. Call getOrCreate first.",
		});
	}

	if (user.accountStatus !== "active") {
		throw new ConvexError({
			code: ERROR_CODES.accountInactive,
			message: "Account is not active",
		});
	}

	const profile = await ctx.db.get(
		"emotional_profiles",
		user.emotionalProfileId
	);
	if (!profile) {
		throw new ConvexError({
			code: ERROR_CODES.profileNotFound,
			message: "Emotional profile not found",
		});
	}

	return { identity, profile, user };
}

export async function requireSessionOwnership(
	ctx: QueryCtx | MutationCtx,
	sessionId: Id<"sessions">
) {
	const { user, profile, identity } = await requireAuth(ctx);

	const session = await ctx.db.get("sessions", sessionId);
	if (!session) {
		throw new ConvexError({
			code: "session_not_found",
			message: "Session not found",
		});
	}

	if (session.emotionalProfileId !== profile._id) {
		throw new ConvexError({
			code: "session_forbidden",
			message: "Session does not belong to this user",
		});
	}

	return { identity, profile, session, user };
}
