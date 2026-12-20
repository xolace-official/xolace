/**
 * Required Clerk setup: the session token (Clerk Dashboard → Sessions →
 * Customize session token, on each instance) must copy the role out of the
 * user's public metadata into a top-level claim next to the Convex audience:
 *
 * ```json
 * { "aud": "convex", "role": "{{user.public_metadata.role}}" }
 * ```
 *
 * Convex receives that session token itself (no JWT template).
 * Users without it get `role: null` (or no claim) and are rejected.
 */

import type { Auth, UserIdentity } from "convex/server";
import { ConvexError } from "convex/values";
import {
	customAction,
	customCtx,
	customMutation,
	customQuery,
} from "convex-helpers/server/customFunctions";

import { action, mutation, query } from "../_generated/server";

export const ADMIN_ROLE = "admin";

interface AuthCtx {
	auth: Auth;
}

export async function requireUserIdentity(ctx: AuthCtx): Promise<UserIdentity> {
	const identity = await ctx.auth.getUserIdentity();
	if (identity === null) {
		throw new ConvexError({
			code: "not_authenticated",
			message: "Not authenticated",
		});
	}
	return identity;
}

export function isAdminIdentity(identity: UserIdentity): boolean {
	return identity.role === ADMIN_ROLE;
}

export async function requireAdminIdentity(
	ctx: AuthCtx
): Promise<UserIdentity> {
	const identity = await requireUserIdentity(ctx);
	if (!isAdminIdentity(identity)) {
		throw new ConvexError({
			code: "forbidden",
			message: "Admin role required",
		});
	}
	return identity;
}

const withAdminIdentity = async (ctx: AuthCtx) => ({
	identity: await requireAdminIdentity(ctx),
});

export const adminQuery = customQuery(query, customCtx(withAdminIdentity));

export const adminMutation = customMutation(
	mutation,
	customCtx(withAdminIdentity)
);

export const adminAction = customAction(action, customCtx(withAdminIdentity));
