import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { awardAchievement } from "../achievements/award";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { KIT_COVER_KEYS, KIT_LIMITS, KIT_TIMER_MINUTES } from "../lib/shared";
import { memoryAccess, ownToolChain } from "../memory/gate";
import { captureKit, madeFromSent } from "./analytics";
import { contentAvailable } from "./content";
import { activeNeeds } from "./curation";
import {
	activeExercises,
	ownReadyPiece,
	ownTools,
	remixedItems,
	remixedKit,
	theirTools,
	xolaceItems,
} from "./draftSources";
import { installVersion } from "./install";
import {
	closed,
	done,
	installOf,
	itemChangeResult,
	refused,
	unavailable,
} from "./installItems";
import { fitsLimit, fitWords } from "./itemWords";
import { lighterToday } from "./lighterToday";
import { noteRemix } from "./notices";
import { addMakerTools } from "./ownTools";
import { ownKit } from "./read";
import { kitsEnabled } from "./switch";
import { moveMakersCopy, sameKit, sameOpens, sameWords } from "./updates";
import {
	clientNeedValidator,
	draftToolValidator,
	editingItemValidator,
	type KitItem,
	type MadeItem,
	madeFromValidator,
	madeItemValidator,
} from "./validators";

/**
 * Making a support kit (#1191, #1238, #1239). `ai/kits.ts` drafts one, from
 * their own tools, from scratch or from a kit they're remixing, and stores
 * nothing; `save` is what commits it: the kit, its first
 * version and the maker's own installed kit, through the same install path as
 * any kit they add. An item drafted from a tool of the maker's own stays that
 * tool, with its history; only what they wrote fresh becomes a kit tool.
 */

/** Tools the offer names before "and three more". */
const TOOLS_NAMED = 2;
const invalid = { code: "invalid" as const, ok: false as const };

/**
 * "Make them a kit" (#1191): offered once at least a kit's worth of their own
 * tools keep helping, and only until they've made one. Null hides it: kits
 * switched off, personal memory off, too few such tools, a kit made, or no
 * needs to pick from, which a kit can't be saved without.
 */
export const offer = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return null;
		}
		const made = await ctx.db
			.query("kits")
			.withIndex("by_maker", (q) => q.eq("makerUserId", profile._id))
			.first();
		if (made || (await activeNeeds(ctx)).length === 0) {
			return null;
		}
		const tools = await theirTools(ctx, profile._id, clientNow(args.now));
		const helping = tools.filter((tool) => tool.helps);
		if (helping.length < KIT_LIMITS.itemsMin) {
			return null;
		}
		return {
			more: helping.length - TOOLS_NAMED,
			names: helping.slice(0, TOOLS_NAMED).map((tool) => tool.name),
		};
	},
	returns: v.union(
		v.null(),
		v.object({ more: v.number(), names: v.array(v.string()) })
	),
});

/** The needs the maker picks 1–3 of. */
export const needs = query({
	args: {},
	handler: async (ctx) => {
		await requireAuth(ctx);
		return kitsEnabled() ? await activeNeeds(ctx) : [];
	},
	returns: v.array(clientNeedValidator),
});

/** The exercises a maker can add, each by the title a kit item points at. */
export const exercises = query({
	args: {},
	handler: async (ctx) => {
		await requireAuth(ctx);
		if (!kitsEnabled()) {
			return [];
		}
		return (await activeExercises(ctx)).map(({ estimatedMinutes, title }) => ({
			minutes: estimatedMinutes,
			title,
		}));
	},
	returns: v.array(v.object({ minutes: v.number(), title: v.string() })),
});

const draftInputResult = v.union(
	v.object({
		/** Remixing, the original's own words for these; null to have them drafted. */
		kit: v.union(
			v.null(),
			v.object({
				coverKey: v.string(),
				forWhen: v.string(),
				name: v.string(),
				needs: v.array(v.string()),
			})
		),
		needs: v.array(clientNeedValidator),
		ok: v.literal(true),
		profileId: v.id("emotional_profiles"),
		tools: v.array(draftToolValidator),
		/**
		 * Remixing, the keys of the tools whose words Xolace never checked for
		 * them (`remixedItems`): they stay out of the model's prompt (#1189).
		 */
		unchecked: v.array(v.string()),
		/** From scratch: what Xolace has to pick from, and what each is. */
		xolaces: v.array(v.object({ about: v.string(), item: draftToolValidator })),
	}),
	v.object({
		code: v.union(v.literal("closed"), v.literal("too_few")),
		ok: v.literal(false),
	})
);

/**
 * What `ai.kits.draft` works from: the items to draft with, by the way in
 * (`./draftSources.ts`), and the needs. `closed` also when the kit to remix
 * isn't theirs any more.
 */
export const draftInput = internalQuery({
	args: {
		forWhen: v.string(),
		from: madeFromValidator,
		needs: v.array(v.string()),
		now: v.number(),
		remixOfKitId: v.optional(v.string()),
	},
	handler: async (ctx, args): Promise<Infer<typeof draftInputResult>> => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const now = clientNow(args.now);
		const active = await activeNeeds(ctx);
		const input = {
			kit: null,
			needs: active,
			ok: true as const,
			profileId: profile._id,
			unchecked: [],
			xolaces: [],
		};
		if (args.from === "remix") {
			const original = await remixedKit(ctx, profile._id, args.remixOfKitId);
			if (!original) {
				return closed;
			}
			const { coverKey, forWhen, name } = original.version;
			const slugs = new Set(active.map((need) => need.slug));
			return {
				...input,
				kit: {
					coverKey,
					forWhen,
					name,
					needs: original.kit.needs.filter((slug) => slugs.has(slug)),
				},
				...(await remixedItems(ctx, profile._id, original)),
			};
		}
		if (args.from === "scratch") {
			const { tools } = await ownTools(ctx, profile._id, { atLeast: 0, now });
			return {
				...input,
				tools,
				xolaces: await xolaceItems(
					ctx,
					args.forWhen,
					active.filter((need) => args.needs.includes(need.slug))
				),
			};
		}
		const { tools, total } = await ownTools(ctx, profile._id, {
			atLeast: KIT_LIMITS.itemsMin,
			now,
		});
		return total < KIT_LIMITS.itemsMin
			? { code: "too_few" as const, ok: false as const }
			: { ...input, tools };
	},
	returns: draftInputResult,
});

/** The item as it's kept (`fitWords`), by the key it's to have; null past a limit. */
function keptItem(item: MadeItem, itemKey: string): KitItem | null {
	const words = fitWords(item);
	const note = item.note?.trim();
	if (
		!(
			words &&
			fitsLimit(note ?? "", KIT_LIMITS.noteMaxChars, 0) &&
			actionFits(item)
		)
	) {
		return null;
	}
	const { note: _, toolId: __, ...rest } = item;
	return { ...rest, ...words, ...(note ? { note } : {}), itemKey };
}

/** The kit's own words and items as they're kept; null past a limit the app also holds. */
function keptKit(
	kit: { coverKey: string; forWhen: string; items: MadeItem[]; name: string },
	keyOf: (item: MadeItem) => string
) {
	const name = kit.name.trim();
	const forWhen = kit.forWhen.trim();
	const items = kit.items
		.map((item) => keptItem(item, keyOf(item)))
		.filter((item) => item !== null);
	const fits =
		fitsLimit(name, KIT_LIMITS.nameMaxChars) &&
		fitsLimit(forWhen, KIT_LIMITS.forWhenMaxChars) &&
		KIT_COVER_KEYS.some((key) => key === kit.coverKey) &&
		items.length === kit.items.length &&
		items.length >= KIT_LIMITS.itemsMin &&
		items.length <= KIT_LIMITS.itemsMax;
	return fits ? { coverKey: kit.coverKey, forWhen, items, name } : null;
}

/** What each item opens is there for the maker to give; a piece only their own. */
export async function allThere(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	items: KitItem[]
): Promise<boolean> {
	for (const item of items) {
		const there =
			item.kind === "piece"
				? await ownReadyPiece(ctx, profileId, item.contentKey)
				: await contentAvailable(ctx, item);
		if (!there) {
			return false;
		}
	}
	return true;
}

function actionFits(item: MadeItem): boolean {
	const action = item.kind === "plain" ? item.action : undefined;
	if (action?.kind === "timer") {
		return (
			Number.isInteger(action.minutes) &&
			action.minutes >= KIT_TIMER_MINUTES.min &&
			action.minutes <= KIT_TIMER_MINUTES.max
		);
	}
	return (
		action === undefined ||
		fitsLimit(action.slot.trim(), KIT_LIMITS.itemFieldMaxChars)
	);
}

/**
 * The items that stand for a tool of the maker's own, by item key, each tool
 * once. The app says which tool an item came from; only one they still hold
 * counts, and an item without one becomes a kit tool.
 */
async function ownToolsOf(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	items: { itemKey: string; toolId?: Id<"memory_items"> }[],
	now: number
): Promise<Map<string, Id<"memory_items">>> {
	const access = await memoryAccess(ctx, profileId, "rememberScreen");
	const own = new Map<string, Id<"memory_items">>();
	const taken = new Set<Id<"memory_items">>();
	for (const { itemKey, toolId } of items) {
		const chain = toolId && (await ownToolChain(ctx, access, toolId, now));
		if (chain && !taken.has(chain)) {
			taken.add(chain);
			own.set(itemKey, chain);
		}
	}
	return own;
}

async function needsFit(ctx: QueryCtx, slugs: string[]): Promise<boolean> {
	if (
		slugs.length < KIT_LIMITS.needsMin ||
		slugs.length > KIT_LIMITS.needsMax ||
		new Set(slugs).size !== slugs.length
	) {
		return false;
	}
	const known = new Set((await activeNeeds(ctx)).map((need) => need.slug));
	return slugs.every((slug) => known.has(slug));
}

/** A Xolacer's kit says so, like the rest of what they make here. */
async function makerTypeOf(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<Doc<"kits">["makerType"]> {
	const xolacer = await ctx.db
		.query("xolacer_profiles")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.first();
	return xolacer?.active && xolacer.complete ? "xolacer" : "user";
}

const saveResult = v.union(
	v.object({
		installId: v.id("kit_installs"),
		kitId: v.id("kits"),
		/** "Someone else might need this" may show: today's check-in was lighter. */
		offerShare: v.boolean(),
		ok: v.literal(true),
	}),
	v.object({
		/**
		 * `closed`: kits are off, or the kit they're remixing isn't theirs any
		 * more. `invalid`: past a limit the app also holds.
		 * `unavailable`: content an item opens is gone.
		 */
		code: v.union(
			v.literal("closed"),
			v.literal("invalid"),
			v.literal("unavailable")
		),
		ok: v.literal(false),
	})
);

/**
 * Save a made kit: private to its maker until they share it (#1240), so it has
 * no credit yet and reads as a draft. `prompted` says Xolace offered it. A
 * remix keeps which kit it came from; that kit's maker gets one quiet note for
 * the first a person saves. The app asks `care.check` before this.
 */
export const save = mutation({
	args: {
		coverKey: v.string(),
		forWhen: v.string(),
		from: madeFromValidator,
		items: v.array(madeItemValidator),
		name: v.string(),
		needs: v.array(v.string()),
		prompted: v.boolean(),
		/** The kit they're remixing, one they have; only with `from: "remix"`. */
		remixOfKitId: v.optional(v.string()),
		/** Their midnight, by the phone's clock: which check-ins are today's. */
		todayStartsAt: v.number(),
	},
	handler: async (ctx, args): Promise<Infer<typeof saveResult>> => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return closed;
		}
		const kept = keptKit(args, () => crypto.randomUUID());
		if (!(kept && (await needsFit(ctx, args.needs)))) {
			return invalid;
		}
		const { items } = kept;
		if (!(await allThere(ctx, profile._id, items))) {
			return unavailable;
		}
		const original =
			args.from === "remix"
				? await remixedKit(ctx, profile._id, args.remixOfKitId)
				: null;
		if (args.from === "remix" && !original) {
			return closed;
		}
		const now = Date.now();
		const kitId = await ctx.db.insert("kits", {
			coverKey: args.coverKey,
			createdAt: now,
			makerType: await makerTypeOf(ctx, profile._id),
			makerUserId: profile._id,
			needs: args.needs,
			...(original ? { remixOfKitId: original.kit._id } : {}),
			shelf: "none",
		});
		const version = { items, number: 1 };
		const versionId = await ctx.db.insert("kit_versions", {
			...version,
			...kept,
			createdAt: now,
			kitId,
			language: "en",
			needs: args.needs,
		});
		await ctx.db.patch("kits", kitId, { liveVersionId: versionId });
		const { installId } = await installVersion(ctx, profile._id, {
			kit: { _id: kitId },
			now,
			own: await ownToolsOf(
				ctx,
				profile._id,
				// Every item was kept, or the save was refused above.
				items.map(({ itemKey }, at) => ({
					itemKey,
					toolId: args.items[at]?.toolId,
				})),
				now
			),
			version: { ...version, _id: versionId },
		});
		await awardAchievement(ctx, profile._id, "first-kit-made", now);
		if (original) {
			await noteRemix(ctx, original, kitId);
		}
		await captureKit(ctx, "kit_made", profile._id, {
			from: madeFromSent(args.from),
			prompted: args.prompted,
		});
		return {
			installId,
			kitId,
			offerShare: await lighterToday(ctx, profile._id, {
				now,
				todayStartsAt: args.todayStartsAt,
			}),
			ok: true,
		};
	},
	returns: saveResult,
});

/**
 * A kit of theirs they may edit, in the version they last saved (`ownKit`), and
 * not in review: the reviewer decides on the version they were sent, so it's
 * taken back first (`review.takeBack`). `install` is
 * null once they removed their own copy: people still hold theirs, so its maker
 * can go on changing it.
 */
async function kitToEdit(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	kitId: string
) {
	const id = kitsEnabled() ? ctx.db.normalizeId("kits", kitId) : null;
	const own = await ownKit(
		ctx,
		id ? await ctx.db.get("kits", id) : null,
		profileId
	);
	return own && !own.kit.pendingReviewId
		? { ...own, install: await installOf(ctx, profileId, own.kit._id) }
		: null;
}

/**
 * A kit they made, as they edit it (#1243): the version they last saved, then the tools of
 * theirs it doesn't hold, to add. Every item has the words it has for others.
 * What they wrote on their own copy, or on a tool of theirs it stands for, may
 * name people and never starts here. Null when it isn't theirs to edit.
 */
export const editing = query({
	args: { kitId: v.string(), now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const found = await kitToEdit(ctx, profile._id, args.kitId);
		if (!found) {
			return null;
		}
		const { install, kit, version } = found;
		const items: Infer<typeof editingItemValidator>[] = version.items.map(
			(item) => ({ ...item, key: item.itemKey, picked: true })
		);
		const inKit = new Set(version.items.map((item) => item.itemKey));
		const theirs = install
			? install.items.filter((entry) => entry.own)
			: (kit.makerTools ?? []);
		const stoodFor = new Set<string>(
			theirs.filter((t) => inKit.has(t.itemKey)).map((t) => t.toolId)
		);
		const { tools } = await ownTools(ctx, profile._id, {
			atLeast: 0,
			now: clientNow(args.now),
		});
		const access = await memoryAccess(ctx, profile._id, "rememberScreen");
		for (const tool of tools) {
			const chain =
				tool.toolId &&
				(await ownToolChain(ctx, access, tool.toolId, clientNow(args.now)));
			if (!(chain && stoodFor.has(chain))) {
				items.push({ ...tool, draftedBy: "maker", picked: false });
			}
		}
		const { coverKey, forWhen, name } = version;
		return {
			coverKey,
			forWhen,
			items,
			name,
			...(kit.shelf === "listed" ? { onShelf: true as const } : {}),
			versionId: version._id,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			coverKey: v.string(),
			forWhen: v.string(),
			items: v.array(editingItemValidator),
			name: v.string(),
			/** Listed: what they save waits for a review before anyone gets it (#1245). */
			onShelf: v.optional(v.literal(true)),
			/** The version this is, for `saveVersion`. */
			versionId: v.id("kit_versions"),
		})
	),
});

/**
 * Save changes to a kit they made (#1243): the next version, live at once off
 * the shelf. On the shelf it waits as the pending one (#1245): what's listed, and
 * everyone who has it, stays as it is until the maker sends it for review, which
 * saving never does, and it's approved. Either way their own copy, if they kept one, moves to it. An item sent with its `itemKey` stays that item
 * while it opens the same thing; opening something else makes it another one,
 * so copies keep the old item and gain the new. The kit's needs are the team's
 * to keep and don't change here. Nobody else is offered this version, and the
 * link doesn't open it, until its maker sends it (`share.link`). Saving the
 * same words again makes no version, and going back to the ones on the shelf
 * leaves nothing to review. `closed` when it isn't theirs to edit, `changed`
 * when they saved another version after the one this started from.
 */
export const saveVersion = mutation({
	args: {
		coverKey: v.string(),
		forWhen: v.string(),
		items: v.array(madeItemValidator),
		kitId: v.string(),
		name: v.string(),
		/** The version they started from (`editing`): a later one is refused as `changed`. */
		versionId: v.string(),
	},
	handler: async (ctx, { kitId, versionId: from, ...args }) => {
		const { profile } = await requireAuth(ctx);
		const found = await kitToEdit(ctx, profile._id, kitId);
		if (!found) {
			return closed;
		}
		const { install, kit, version: saved } = found;
		const before = new Map(saved.items.map((item) => [item.itemKey, item]));
		const taken = new Set<string>();
		const kept = keptKit(args, (item) => {
			const was = item.itemKey ? before.get(item.itemKey) : undefined;
			if (was && !taken.has(was.itemKey) && sameOpens(was, item)) {
				taken.add(was.itemKey);
				return was.itemKey;
			}
			return crypto.randomUUID();
		});
		if (!kept) {
			return invalid;
		}
		if (sameKit(kept, saved)) {
			return done;
		}
		// Saved since, on another phone: this one would write over what that changed.
		if (saved._id !== from) {
			return refused("changed");
		}
		// What's gone since it was made stays as it is, drawn as unavailable, so
		// it never stops them changing the rest.
		const added = kept.items.filter((item) => !before.has(item.itemKey));
		if (!(await allThere(ctx, profile._id, added))) {
			return unavailable;
		}
		// What they kept over Xolace's suggestion was about the words it had then,
		// and only making a kit suggests any: whatever the client sends is dropped,
		// and the check at sending reads the new words (`privateParts`).
		const items = kept.items.map((item) => {
			const was = before.get(item.itemKey);
			return {
				...item,
				keptFlags: was && sameWords(was, item) ? was.keptFlags : undefined,
			};
		});
		const now = Date.now();
		const own = await ownToolsOf(
			ctx,
			profile._id,
			kept.items.flatMap(({ itemKey }, at) =>
				before.has(itemKey) ? [] : [{ itemKey, toolId: args.items[at]?.toolId }]
			),
			now
		);
		// Not always the one they edited: a version can be left behind (`sameKit`).
		const newest = await ctx.db
			.query("kit_versions")
			.withIndex("by_kit_and_number", (q) => q.eq("kitId", kit._id))
			.order("desc")
			.first();
		const versionId = await ctx.db.insert("kit_versions", {
			...kept,
			createdAt: now,
			items,
			kitId: kit._id,
			language: saved.language,
			needs: kit.needs,
			number: (newest ?? saved).number + 1,
		});
		if (kit.shelf === "listed") {
			const listed =
				kit.liveVersionId &&
				(await ctx.db.get("kit_versions", kit.liveVersionId));
			await ctx.db.patch("kits", kit._id, {
				pendingVersionId:
					listed && sameKit(kept, listed) ? undefined : versionId,
			});
		} else {
			await ctx.db.patch("kits", kit._id, {
				coverKey: kept.coverKey,
				liveVersionId: versionId,
			});
		}
		const version = await ctx.db.get("kit_versions", versionId);
		if (version && install) {
			await moveMakersCopy(ctx, install, { next: version, saved }, own);
		} else if (own.size > 0) {
			await addMakerTools(ctx, kit, items, own);
		}
		return done;
	},
	returns: v.union(
		itemChangeResult,
		v.object({
			code: v.union(v.literal("invalid"), v.literal("changed")),
			ok: v.literal(false),
		})
	),
});
