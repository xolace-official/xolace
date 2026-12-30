import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type QueryCtx } from "../_generated/server";
import { hasChatV1 } from "../lib/pushNotifications";
import { type Person, requireChat } from "./live";
import { isBanned } from "./moderation/restrictions";

/**
 * How a phone's push code says whose phone it is, since it runs without the app and can't sign in
 * (ADR 0020). It opens someone's private chats, so it is as hard to guess as a key, only its hash
 * is kept, and it never goes in a log or an answer again.
 *
 * It dies with its phone's row, as that retires (`deletePushDevice`), as a build from before Chat
 * v1 registers the phone (`registerToken`), and with a ban. `phoneWith` asks again each time whether
 * the account and the person may still use it.
 *
 * It also dies of age. We never hear that a phone's session ended somewhere else, only that the
 * signed-in app stopped asking for a new one, as it does each week it is opened
 * (`use-preview-credential.ts`).
 */

const BYTES = 32;

/** Long enough that a phone left closed for some weeks still shows what its pushes say. */
export const GOOD_FOR_MS = 30 * 24 * 60 * 60_000;

const base64Url = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");

/** What `mint` makes, and nothing else. */
export const CREDENTIAL = /^[A-Za-z0-9_-]{43}$/;

/**
 * Only in an action, where `crypto.getRandomValues` is the platform's own: a mutation's comes from
 * a seed, so that it can run again and do the same.
 */
export const mint = () =>
	base64Url(crypto.getRandomValues(new Uint8Array(BYTES)));

/** Of 256 random bits, so nobody finds them by trying, and no salt is needed. */
export const hashOf = async (credential: string) =>
	base64Url(
		new Uint8Array(
			await crypto.subtle.digest(
				"SHA-256",
				new TextEncoder().encode(credential)
			)
		)
	);

/** Gives the caller's phone this one, in place of its last. False when it isn't theirs to have. */
export const keep = internalMutation({
	args: { hash: v.string(), pushToken: v.string() },
	handler: async (ctx, { hash, pushToken }) => {
		const { profile } = await requireChat(ctx);
		const rows = await ctx.db
			.query("push_devices")
			.withIndex("by_token", (q) => q.eq("expoPushToken", pushToken))
			.collect();
		const phone = rows.find(
			(row) =>
				row.emotionalProfileId === profile._id &&
				row.retiringSince === undefined &&
				hasChatV1(row)
		);
		if (!phone) {
			return false;
		}
		await ctx.db.patch("push_devices", phone._id, {
			previewCredentialHash: hash,
			previewCredentialIssuedAt: Date.now(),
		});
		return true;
	},
	returns: v.boolean(),
});

/** The phone with this credential, and whose it is. Null once it is dead, whatever killed it. */
export async function phoneWith(
	ctx: QueryCtx,
	hash: string
): Promise<(Person & { device: Doc<"push_devices"> }) | null> {
	const device = await ctx.db
		.query("push_devices")
		.withIndex("by_previewCredentialHash", (q) =>
			q.eq("previewCredentialHash", hash)
		)
		.unique();
	const { emotionalProfileId, previewCredentialIssuedAt: issuedAt } =
		device ?? {};
	if (
		!(device && emotionalProfileId) ||
		issuedAt === undefined ||
		Date.now() - issuedAt >= GOOD_FOR_MS
	) {
		return null;
	}
	const profile = await ctx.db.get("emotional_profiles", emotionalProfileId);
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
	return profile &&
		user?.accountStatus === "active" &&
		!(await isBanned(ctx, profile._id))
		? { device, profile, user }
		: null;
}
