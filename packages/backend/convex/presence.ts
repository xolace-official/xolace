import { Presence } from "@convex-dev/presence";
import { v } from "convex/values";
import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { mutation, type QueryCtx, query } from "./_generated/server";
import { requireAuth } from "./lib/auth";
import {
	PRESENCE_HEARTBEAT_MS,
	PRESENCE_ROOM as SHARED_PRESENCE_ROOM,
} from "./lib/shared";

/**
 * The react-native hook's background handler posts to `/api/mutation` with the
 * path `"presence:disconnect"` hardcoded, so renaming the module silently
 * breaks graceful disconnect on backgrounding.
 */
export const presence = new Presence(components.presence);

export const PRESENCE_ROOM = SHARED_PRESENCE_ROOM;

export const HEARTBEAT_INTERVAL_MS = PRESENCE_HEARTBEAT_MS;

/**
 * `args.userId` exists only to satisfy the hook's signature and is ignored.
 */
export const heartbeat = mutation({
	args: {
		interval: v.number(),
		roomId: v.string(),
		sessionId: v.string(),
		userId: v.string(),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		return await presence.heartbeat(
			ctx,
			PRESENCE_ROOM,
			profile._id,
			args.sessionId,
			// The component sets the session deadline to `interval * 2.5`, so
			// an unclamped arg is a client-controlled expiry.
			Math.min(args.interval, HEARTBEAT_INTERVAL_MS)
		);
	},
	returns: v.object({ roomToken: v.string(), sessionToken: v.string() }),
});

/** This returns an empty array by design. */
export const list = query({
	args: { roomToken: v.string() },
	handler: async () => [],
	returns: v.array(
		v.object({
			lastDisconnected: v.number(),
			online: v.boolean(),
			userId: v.string(),
		})
	),
});

export const disconnect = mutation({
	args: { sessionToken: v.string() },
	handler: async (ctx, args) => {
		// No auth check: the hook fires this over plain HTTP from the
		// background handler, with no Convex auth token attached. Possession of
		// the opaque session token is the authorization.
		return await presence.disconnect(ctx, args.sessionToken);
	},
	returns: v.null(),
});

const PRESENCE_ROOM_LIMIT = 512;

export async function presentProfileIds(
	ctx: QueryCtx
): Promise<Set<Id<"emotional_profiles">>> {
	const online = await presence.listRoom(
		ctx,
		PRESENCE_ROOM,
		true,
		PRESENCE_ROOM_LIMIT
	);
	return new Set(online.map((p) => p.userId as Id<"emotional_profiles">));
}

export async function isPresent(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<boolean> {
	const rooms = await presence.listUser(ctx, emotionalProfileId, true, 1);
	return rooms.length > 0;
}
