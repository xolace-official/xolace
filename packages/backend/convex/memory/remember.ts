import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, type QueryCtx, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { ERROR_CODES, MEMORY_CORRECTION_MAX_CHARS } from "../lib/shared";
import { admitCorrection, isCorrectable } from "./correctionPolicy";
import { forgetItems, undoForget as undo } from "./forget";
import {
	type MemoryAccess,
	memoryAccess,
	type RememberedItem,
	reachableItem,
	rememberedItems,
} from "./gate";
import { correctOnScreen } from "./items";
import { queueProfileBuild } from "./profileStore";

// =============================================================
// WHAT XOLACE REMEMBERS (#1080, spec #1073): the screen where a user sees
// the memory items Xolace keeps and confirms, declines, corrects or forgets
// one. Every read goes through the memory gate, so the screen shows exactly
// what a reader may hold: personal memory off shows nothing. Provisional:
// shipped to watch how people use it.
// =============================================================

/**
 * The screen's groups: people, what weighs, what helps, goals and coming up.
 * Items carry no group of their own yet: it follows from their type, and a
 * fact is what weighs. The values are the first five of the memory profile's
 * sections (#1083), so the screen and the profile share one vocabulary.
 */
export const rememberGroupValidator = v.union(
	v.literal("people"),
	v.literal("weighs"),
	v.literal("helps"),
	v.literal("goals"),
	v.literal("coming_up")
);
type RememberGroup = Infer<typeof rememberGroupValidator>;

const groupOf = (item: Pick<RememberedItem, "type">): RememberGroup => {
	switch (item.type) {
		case "person":
			return "people";
		case "tool":
		case "preference":
			return "helps";
		default:
			return "weighs";
	}
};

/** Whether Xolace may say it back as theirs on the screen: said or confirmed. */
const isTheirs = (item: Pick<RememberedItem, "origin" | "status">) =>
	item.origin === "stated" || item.status === "confirmed";

/** A guess nobody asked them about yet: what the quiet badge counts. */
const isWaiting = (item: Pick<RememberedItem, "origin" | "status">) =>
	item.origin === "inferred" && item.status === "suggested";

/** Their memory as the screen reads it, through the gate. */
async function screenAccess(ctx: QueryCtx): Promise<MemoryAccess> {
	const { profile } = await requireAuth(ctx);
	return await memoryAccess(ctx, profile._id, "rememberScreen");
}

/** Forgets still inside their undo window, newest first. */
const FORGOTTEN_SHOWN = 20;

/** Everything the screen shows. */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const access = await screenAccess(ctx);
		const items = await rememberedItems(ctx, access);
		const forgotten = await ctx.db
			.query("memory_forgets")
			.withIndex("by_emotionalProfileId_and_purgeAt", (q) =>
				q.eq("emotionalProfileId", access.profileId).gt("purgeAt", Date.now())
			)
			.order("desc")
			.take(FORGOTTEN_SHOWN);
		return {
			forgotten: forgotten.map((f) => ({
				id: f._id,
				purgeAt: f.purgeAt,
				text: f.text,
			})),
			items: items.map((i) => ({
				correctable: isCorrectable(i),
				group: groupOf(i),
				id: i.id,
				mark: isTheirs(i) ? ("told" as const) : ("guess" as const),
				text: i.text,
				waiting: isWaiting(i),
			})),
			personalMemory: access.personalMemory,
			waiting: items.filter(isWaiting).length,
		};
	},
	returns: v.object({
		/** Forgets they can still undo. */
		forgotten: v.array(
			v.object({
				id: v.id("memory_forgets"),
				purgeAt: v.number(),
				text: v.string(),
			})
		),
		items: v.array(
			v.object({
				/** A fact, person or preference, never a feeling. */
				correctable: v.boolean(),
				group: rememberGroupValidator,
				id: v.id("memory_items"),
				/** "you told me" or "my guess". */
				mark: v.union(v.literal("told"), v.literal("guess")),
				text: v.string(),
				/** A guess waiting for them to confirm or decline. */
				waiting: v.boolean(),
			})
		),
		personalMemory: v.boolean(),
		/** How many guesses wait for them. */
		waiting: v.number(),
	}),
});

/** How many guesses wait for them: the quiet badge where the screen opens. */
export const waiting = query({
	args: {},
	handler: async (ctx) => {
		const access = await screenAccess(ctx);
		return (await rememberedItems(ctx, access)).filter(isWaiting).length;
	},
	returns: v.number(),
});

/** An item of theirs a reader may see, or `memoryItemGone`. */
async function theirItem(
	ctx: QueryCtx,
	itemId: Id<"memory_items">
): Promise<{ access: MemoryAccess; item: Doc<"memory_items"> }> {
	const access = await screenAccess(ctx);
	const item = await reachableItem(ctx, access, itemId);
	if (!item) {
		throw new ConvexError({
			code: ERROR_CODES.memoryItemGone,
			message: "That memory is gone.",
		});
	}
	return { access, item };
}

/** Confirm a guess: Xolace may say it back as theirs. */
export const confirm = mutation({
	args: { itemId: v.id("memory_items") },
	handler: async (ctx, { itemId }) => {
		const { access, item } = await theirItem(ctx, itemId);
		if (item.status !== "confirmed") {
			await ctx.db.patch("memory_items", item._id, { status: "confirmed" });
			// A guess the profile held as one now speaks as theirs (#1083).
			await queueProfileBuild(ctx, access.profileId);
		}
		return null;
	},
	returns: v.null(),
});

/** Decline a guess: it leaves every reader, and extraction never revives it. */
export const decline = mutation({
	args: { itemId: v.id("memory_items") },
	handler: async (ctx, { itemId }) => {
		const { access, item } = await theirItem(ctx, itemId);
		await ctx.db.patch("memory_items", item._id, { status: "declined" });
		await queueProfileBuild(ctx, access.profileId);
		return null;
	},
	returns: v.null(),
});

/**
 * Correct an item in their words: a new version every reader sees in place
 * of the old one, as a correction by talking makes (#1082). Refused with
 * `memoryCorrectionRefused` when memory can't keep it.
 */
export const correct = mutation({
	args: { itemId: v.id("memory_items"), text: v.string() },
	handler: async (ctx, { itemId, text }) => {
		const { access, item } = await theirItem(ctx, itemId);
		const words = text.trim();
		const admitted =
			words.length > 0 &&
			words.length <= MEMORY_CORRECTION_MAX_CHARS &&
			admitCorrection(
				{ item, quote: words, text: words },
				{ crisis: false, peopleOnly: false, text: words },
				[]
			);
		if (!admitted) {
			throw new ConvexError({
				code: ERROR_CODES.memoryCorrectionRefused,
				message: "Xolace can't keep that.",
			});
		}
		await correctOnScreen(ctx, access.profileId, access.generation, {
			id: item._id,
			text: words,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Forget an item: hidden from every reader at once, undoable for seven
 * days, then purged (memory/forget.ts).
 */
export const forget = mutation({
	args: { itemId: v.id("memory_items") },
	handler: async (ctx, { itemId }) => {
		const { access, item } = await theirItem(ctx, itemId);
		return await forgetItems(ctx, access.profileId, [item], item.text);
	},
	returns: v.object({
		forgetId: v.id("memory_forgets"),
		purgeAt: v.number(),
	}),
});

/** Undo a forget inside its window. False once it is too late. */
export const undoForget = mutation({
	args: { forgetId: v.id("memory_forgets") },
	handler: async (ctx, { forgetId }) => {
		const { profile } = await requireAuth(ctx);
		return await undo(ctx, profile._id, forgetId);
	},
	returns: v.boolean(),
});
