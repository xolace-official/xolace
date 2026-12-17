import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, type QueryCtx, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { ERROR_CODES, MEMORY_CORRECTION_MAX_CHARS } from "../lib/shared";
import { admitCorrection, isCorrectable } from "./correctionPolicy";
import { doNotRecordOf, wordsToBlock } from "./doNotRecord";
import { forgetItems, recordTopic, undoForget as undo } from "./forget";
import {
	type MemoryAccess,
	memoryAccess,
	type RememberedItem,
	reachableItem,
	rememberedItems,
	rememberedItemsPage,
} from "./gate";
import { correctOnScreen } from "./items";
import { queueProfileBuild } from "./profileStore";
import { coversTopic, topicOf } from "./topicPolicy";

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
		// Its text names its day, so the screen shows it as it is (#1084).
		case "upcoming_event":
			return "coming_up";
		// An anticipated moment (#1087) too: a time that weighs on them.
		default:
			return "weighs";
	}
};

/**
 * Whether Xolace may say it back as theirs on the screen: said or confirmed.
 * An anticipated moment never is (#1087): always Xolace's guess, even one
 * they said is right, so its "Don't check in" stays on the screen.
 */
const isTheirs = (item: Pick<RememberedItem, "origin" | "status" | "type">) =>
	item.type !== "anticipated_moment" &&
	(item.origin === "stated" || item.status === "confirmed");

/** A guess nobody asked them about yet: what the quiet badge counts. */
const isWaiting = (item: Pick<RememberedItem, "origin" | "status">) =>
	item.origin === "inferred" && item.status === "suggested";

/** Their memory as the screen reads it, through the gate. */
async function screenAccess(ctx: QueryCtx): Promise<MemoryAccess> {
	const { profile } = await requireAuth(ctx);
	return await memoryAccess(ctx, profile._id, "rememberScreen");
}

/** One item as the screen shows it. */
const shownItem = (i: RememberedItem) => ({
	// An anticipated moment (#1087): declining it turns its check-ins off.
	...(i.type === "anticipated_moment" ? { checksIn: true } : {}),
	correctable: isCorrectable(i),
	group: groupOf(i),
	id: i.id,
	mark: isTheirs(i) ? ("told" as const) : ("guess" as const),
	text: i.text,
	waiting: isWaiting(i),
});

const shownItemValidator = v.object({
	/**
	 * An anticipated moment Xolace checks in around (#1087): declining it
	 * turns that off. Older builds show it as any guess.
	 */
	checksIn: v.optional(v.boolean()),
	/** A fact, person or preference, never a feeling. */
	correctable: v.boolean(),
	group: rememberGroupValidator,
	id: v.id("memory_items"),
	/** "you told me" or "my guess". */
	mark: v.union(v.literal("told"), v.literal("guess")),
	text: v.string(),
	/** A guess waiting for them to confirm or decline. */
	waiting: v.boolean(),
});

/** Forgets still inside their undo window, newest first. */
const FORGOTTEN_SHOWN = 20;

/** Forgets they can still undo at `now`, newest first. */
async function undoable(ctx: QueryCtx, access: MemoryAccess, now: number) {
	const forgotten = await ctx.db
		.query("memory_forgets")
		.withIndex("by_emotionalProfileId_and_purgeAt", (q) =>
			q.eq("emotionalProfileId", access.profileId).gt("purgeAt", now)
		)
		.order("desc")
		.take(FORGOTTEN_SHOWN);
	return forgotten.map((f) => ({
		id: f._id,
		purgeAt: f.purgeAt,
		text: f.text,
	}));
}

const forgottenValidator = v.array(
	v.object({
		id: v.id("memory_forgets"),
		purgeAt: v.number(),
		text: v.string(),
	})
);

/**
 * Everything the screen showed before it paged: the newest hundred items
 * only. Kept for builds out there; the screen now reads `overview` and pages
 * the items with `itemsPage`.
 * @deprecated Use `overview` and `itemsPage`.
 */
// DEPRECATED(remove-after: app >= first version whose What Xolace remembers screen pages): reads only the newest 100 items; replaced by overview + itemsPage.
export const list = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const now = clientNow(args.now);
		const access = await screenAccess(ctx);
		const items = await rememberedItems(ctx, access, now);
		return {
			forgotten: await undoable(ctx, access, now),
			items: items.map(shownItem),
			personalMemory: access.personalMemory,
			waiting: items.filter(isWaiting).length,
		};
	},
	returns: v.object({
		/** Forgets they can still undo. */
		forgotten: forgottenValidator,
		items: v.array(shownItemValidator),
		personalMemory: v.boolean(),
		/** How many guesses wait for them. */
		waiting: v.number(),
	}),
});

/** The screen's frame: whether memory is on, and the forgets they can undo. */
export const overview = query({
	// When the undo windows are read: one closes at its `purgeAt`.
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const access = await screenAccess(ctx);
		return {
			forgotten: await undoable(ctx, access, clientNow(args.now)),
			personalMemory: access.personalMemory,
		};
	},
	returns: v.object({
		/** Forgets they can still undo. */
		forgotten: forgottenValidator,
		personalMemory: v.boolean(),
	}),
});

/**
 * Their items as the screen shows them, newest first, a page at a time, so
 * every item they have can be seen and acted on. A page can be short: items
 * out of reach are left out.
 */
export const itemsPage = query({
	args: { now: queryNowArg, paginationOpts: paginationOptsValidator },
	handler: async (ctx, { now, paginationOpts }) => {
		const access = await screenAccess(ctx);
		const read = await rememberedItemsPage(
			ctx,
			access,
			paginationOpts,
			clientNow(now)
		);
		return { ...read, page: read.page.map(shownItem) };
	},
	returns: paginationResultValidator(shownItemValidator),
});

/** How many of their newest items a topic preview looks through. */
const TOPIC_READ = 500;

/** The most items one topic forget takes, as the preview shows them. */
const TOPIC_MAX_ITEMS = 100;

/**
 * Forget a topic, step one (#1081): the items a topic covers, through the
 * gate, before anything happens. `topic` is what they named, without the
 * asking; empty when they named nothing a do-not-record entry could block
 * by, or wrote more than a topic, and then it covers nothing.
 */
export const previewTopic = query({
	args: { now: queryNowArg, text: v.string() },
	handler: async (ctx, { now, text }) => {
		const access = await screenAccess(ctx);
		const topic = topicOf(text);
		const items = topic
			? (await rememberedItems(ctx, access, clientNow(now), TOPIC_READ))
					.filter((i) => coversTopic(i, topic))
					.slice(0, TOPIC_MAX_ITEMS)
			: [];
		return { items: items.map(shownItem), topic };
	},
	returns: v.object({
		items: v.array(shownItemValidator),
		topic: v.string(),
	}),
});

/** How many guesses wait for them: the quiet badge where the screen opens. */
export const waiting = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const access = await screenAccess(ctx);
		return (await rememberedItems(ctx, access, clientNow(args.now))).filter(
			isWaiting
		).length;
	},
	returns: v.number(),
});

/** An item of theirs a reader may see, or `memoryItemGone`. */
async function theirItem(
	ctx: QueryCtx,
	itemId: Id<"memory_items">
): Promise<{ access: MemoryAccess; item: Doc<"memory_items"> }> {
	const access = await screenAccess(ctx);
	// Mutations only: they read the clock.
	const item = await reachableItem(ctx, access, itemId, Date.now());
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
		const candidate = { item, quote: words, text: words };
		const source = { crisis: false, peopleOnly: false, text: words };
		const admitted =
			words.length > 0 &&
			words.length <= MEMORY_CORRECTION_MAX_CHARS &&
			admitCorrection(candidate, source, []);
		if (!admitted) {
			throw new ConvexError({
				code: ERROR_CODES.memoryCorrectionRefused,
				message: "Xolace can't keep that.",
			});
		}
		// Their Never learn list, read whole, as extraction blocks by it.
		const never = await doNotRecordOf(ctx, access.profileId);
		if (!admitCorrection(candidate, source, never.flatMap(wordsToBlock))) {
			throw new ConvexError({
				code: ERROR_CODES.memoryCorrectionNeverLearn,
				message: "That's on their Never learn list.",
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

/** Entries the screen shows, newest first. Blocking reads every entry. */
const DO_NOT_RECORD_SHOWN = 200;

/**
 * The do-not-record list (#1081): what they asked Xolace never to learn, in
 * their words, newest first. It outlives personal memory off, so it reads
 * past the gate, theirs alone; only the data wipe and account deletion clear it.
 */
export const doNotRecord = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const entries = await ctx.db
			.query("memory_do_not_record")
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.take(DO_NOT_RECORD_SHOWN);
		return entries.map((e) => ({
			createdAt: e.createdAt,
			id: e._id,
			text: e.text,
		}));
	},
	returns: v.array(
		v.object({
			createdAt: v.number(),
			id: v.id("memory_do_not_record"),
			text: v.string(),
		})
	),
});

/**
 * Clear an entry off their do-not-record list (#1081): Xolace may learn it
 * again from what they say next, and the next rebuild of an episode keeps
 * its words. Clearing an entry of a forget still inside its window leaves
 * the forget as it is. An entry that is gone or not theirs changes nothing.
 */
export const clearDoNotRecord = mutation({
	args: { entryId: v.id("memory_do_not_record") },
	handler: async (ctx, { entryId }) => {
		const { profile } = await requireAuth(ctx);
		const entry = await ctx.db.get("memory_do_not_record", entryId);
		if (entry?.emotionalProfileId === profile._id) {
			await ctx.db.delete("memory_do_not_record", entryId);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Forget a topic, step two (#1081): exactly the items they confirmed from
 * its preview, each checked through the gate again (the search is never run
 * again), as one forget with one undo, and the topic on the do-not-record
 * list in their words. An item no longer in reach is left out. With no item
 * left, only the topic goes on the list, and there is nothing to undo.
 * Refused with `memoryTopicRefused` when `topicOf` finds no topic in it.
 */
export const forgetTopic = mutation({
	args: { itemIds: v.array(v.id("memory_items")), text: v.string() },
	handler: async (ctx, { itemIds, text }) => {
		const access = await screenAccess(ctx);
		const topic = topicOf(text);
		if (!topic || itemIds.length > TOPIC_MAX_ITEMS) {
			throw new ConvexError({
				code: ERROR_CODES.memoryTopicRefused,
				message: "Say what Xolace should forget.",
			});
		}
		const items: Doc<"memory_items">[] = [];
		const now = Date.now();
		for (const id of new Set(itemIds)) {
			const item = await reachableItem(ctx, access, id, now);
			if (item) {
				items.push(item);
			}
		}
		const forgotten =
			items.length > 0
				? await forgetItems(ctx, access.profileId, items, topic)
				: null;
		await recordTopic(ctx, access.profileId, topic, forgotten?.forgetId);
		return {
			forgetId: forgotten?.forgetId ?? null,
			purgeAt: forgotten?.purgeAt ?? null,
		};
	},
	returns: v.object({
		/** Null when no item was left to forget: nothing to undo. */
		forgetId: v.union(v.id("memory_forgets"), v.null()),
		purgeAt: v.union(v.number(), v.null()),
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
