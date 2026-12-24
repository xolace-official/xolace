import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import type { AnchorAnswer } from "../followUps/anchors";
import { anchoredTool, memoryAccess } from "../memory/gate";
import { copyOfTool } from "./installItems";
import { itemTakenDown } from "./links";
import { dropHeavierFlags, flagHeavier } from "./watch";

/**
 * A kit's numbers (#1254, #1196): people, never answers, and nothing that says who.
 * Every count only goes up. Someone is counted once per kit through marks on
 * their copy (`countedAnswered` …), purged with it, so removing the kit or
 * deleting an account takes nobody off, and adding it again may count them twice.
 * The maker's own copy never counts, nor does anything once the kit is taken down.
 *
 * This file is the only writer of the counts, which are for the team alone
 * (`../admin/kits.ts`): a maker reads the snapshot taken each Monday
 * (`./statsSnapshot.ts`), and never `kit_stats`, whose every change would reach
 * their open app and say when someone came.
 */

type Counts = Pick<
	Doc<"kit_stats">,
	"added" | "answered" | "heavier" | "helped" | "notHelped" | "remixed"
>;
type Counted = Partial<Record<keyof Counts, true>>;

export const NOBODY: Counts = {
	added: 0,
	answered: 0,
	heavier: 0,
	helped: 0,
	notHelped: 0,
	remixed: 0,
};

/** A kit nobody has added has no row. */
export const statsOf = (ctx: QueryCtx, kitId: Id<"kits">) =>
	ctx.db
		.query("kit_stats")
		.withIndex("by_kitId", (q) => q.eq("kitId", kitId))
		.unique();

/** What its maker sees; none until there's something to show. */
export const snapshotOf = (ctx: QueryCtx, kitId: Id<"kits">) =>
	ctx.db
		.query("kit_stats_snapshots")
		.withIndex("by_kitId", (q) => q.eq("kitId", kitId))
		.unique();

/** One more person in each of these. */
async function count(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	counted: Counted,
	heavierItem?: string
): Promise<void> {
	if (kit.shelf === "taken_down") {
		return;
	}
	const stats = await statsOf(ctx, kit._id);
	const { added, answered, heavier, helped, notHelped, remixed } =
		stats ?? NOBODY;
	const heavierItems = stats?.heavierItems ?? [];
	const people =
		(heavierItems.find((i) => i.itemKey === heavierItem)?.people ?? 0) + 1;
	const next = {
		added: added + Number(counted.added ?? 0),
		answered: answered + Number(counted.answered ?? 0),
		heavier: heavier + Number(counted.heavier ?? 0),
		heavierItems: heavierItem
			? [
					...heavierItems.filter((i) => i.itemKey !== heavierItem),
					{ itemKey: heavierItem, people },
				]
			: heavierItems,
		helped: helped + Number(counted.helped ?? 0),
		notHelped: notHelped + Number(counted.notHelped ?? 0),
		remixed: remixed + Number(counted.remixed ?? 0),
	};
	if (stats) {
		await ctx.db.patch("kit_stats", stats._id, next);
	} else {
		await ctx.db.insert("kit_stats", { ...next, kitId: kit._id });
	}
	if (heavierItem) {
		await flagHeavier(ctx, kit._id, heavierItem, people);
	}
}

/** A takedown of the kit: its numbers go, and `count` starts none again. */
export async function dropStats(
	ctx: MutationCtx,
	kitId: Id<"kits">
): Promise<void> {
	const stats = await statsOf(ctx, kitId);
	if (stats) {
		await ctx.db.delete("kit_stats", stats._id);
	}
	const snapshot = await snapshotOf(ctx, kitId);
	if (snapshot) {
		await ctx.db.delete("kit_stats_snapshots", snapshot._id);
	}
	await dropHeavierFlags(ctx, kitId);
}

/** A takedown of one item: how many felt worse after it goes, the kit's own numbers stay. */
export async function dropItemStats(
	ctx: MutationCtx,
	kitId: Id<"kits">,
	itemKey: string
): Promise<void> {
	const stats = await statsOf(ctx, kitId);
	if (stats) {
		await ctx.db.patch("kit_stats", stats._id, {
			heavierItems: stats.heavierItems.filter((i) => i.itemKey !== itemKey),
		});
	}
	await dropHeavierFlags(ctx, kitId, itemKey);
}

/**
 * Someone added it, who didn't make it. Scheduled by the add (`./install.ts`),
 * so a burst of adds on one kit never retries an install over its row.
 */
export const countAdded = internalMutation({
	args: { kitId: v.id("kits") },
	handler: async (ctx, { kitId }) => {
		const kit = await ctx.db.get("kits", kitId);
		if (kit) {
			await count(ctx, kit, { added: true });
		}
		return null;
	},
	returns: v.null(),
});

/** "Didn't get to it" says nothing of the item, so it isn't here. */
const SAID: Partial<Record<AnchorAnswer, "heavier" | "helped" | "notHelped">> =
	{
		a_little: "helped",
		heavier: "heavier",
		helped: "helped",
		not_this_time: "notHelped",
	};

/**
 * They answered a check-in that asked about a tool: any check-in, and nothing for
 * a tool of their own. A tool only picked in What helped?, or guessed to be what
 * helped, wasn't asked about. Scheduled by the answer (`../followUps/resolve.ts`),
 * so a busy kit's row never holds one up. Run twice, the marks count it once.
 */
export const countAnswer = internalMutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (!(card?.anchorItemId && card.anchorAnswer)) {
			return null;
		}
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		const tool = await anchoredTool(ctx, access, card.anchorItemId, Date.now());
		if (tool) {
			await countSaid(ctx, tool, card.anchorAnswer);
		}
		return null;
	},
	returns: v.null(),
});

async function countSaid(
	ctx: MutationCtx,
	tool: Doc<"memory_items">,
	answer: AnchorAnswer
): Promise<void> {
	const said = SAID[answer];
	const held = said && (await copyOfTool(ctx, tool));
	const kit = held && (await ctx.db.get("kits", held.install.kitId));
	if (!kit) {
		return;
	}
	const { entry, install } = held;
	if (
		kit.makerUserId === install.emotionalProfileId ||
		itemTakenDown(kit, entry.itemKey)
	) {
		return;
	}
	const heavierItems = install.countedHeavierItems ?? [];
	const counted: Counted = {
		...(install.countedAnswered ? {} : { answered: true }),
		...(said === "helped" && !install.countedHelped ? { helped: true } : {}),
		...(said === "notHelped" && !install.countedNotHelped
			? { notHelped: true }
			: {}),
		...(said === "heavier" && heavierItems.length === 0
			? { heavier: true }
			: {}),
	};
	const heavierItem =
		said === "heavier" && !heavierItems.includes(entry.itemKey)
			? entry.itemKey
			: undefined;
	if (Object.keys(counted).length === 0 && !heavierItem) {
		return;
	}
	await ctx.db.patch("kit_installs", install._id, {
		countedAnswered: true,
		...(heavierItem
			? { countedHeavierItems: [...heavierItems, heavierItem] }
			: {}),
		...(counted.helped ? { countedHelped: true } : {}),
		...(counted.notHelped ? { countedNotHelped: true } : {}),
	});
	await count(ctx, kit, counted, heavierItem);
}

/** Whether they have another kit made from this one, besides `madeId`. */
async function remixedBefore(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	originalId: Id<"kits">,
	madeId: Id<"kits">
): Promise<boolean> {
	for await (const made of ctx.db
		.query("kits")
		.withIndex("by_maker", (q) => q.eq("makerUserId", profileId))) {
		if (made.remixOfKitId === originalId && made._id !== madeId) {
			return true;
		}
	}
	return false;
}

/**
 * They made their own kit from their copy: it counts the first time. Each save
 * makes a new kit, so saving over and over can't add up, nor can removing the
 * original and adding it again while they keep a remix of it.
 */
export async function countRemix(
	ctx: MutationCtx,
	{ install, kit }: { install: Doc<"kit_installs">; kit: Doc<"kits"> },
	/** The kit they just made from it. */
	madeId: Id<"kits">
): Promise<void> {
	const profileId = install.emotionalProfileId;
	if (
		kit.makerUserId === profileId ||
		install.remixNoted ||
		(await remixedBefore(ctx, profileId, kit._id, madeId))
	) {
		return;
	}
	await ctx.db.patch("kit_installs", install._id, { remixNoted: true });
	await count(ctx, kit, { remixed: true });
}
