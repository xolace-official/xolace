import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { requireSignedIn } from "../lib/auth";
import { queryNowArg } from "../lib/queryClock";
import { KIT_SHELF_LIMITS } from "../lib/shared";
import { activeNeeds, inTeamOrder, shelfConfig } from "./curation";
import { hiddenFrom, type IsHidden } from "./hides";
import { type KitCard, kitCard, listedKit } from "./read";
import { makerTypeNow } from "./remix";
import { kitsEnabled } from "./switch";
import {
	clientNeedValidator,
	kitCardValidator,
	type MakerType,
} from "./validators";

/** How many kits Explore's section and each rail of the shelf show. */
const RAIL_SIZE = KIT_SHELF_LIMITS.kitsPerRail;
/** More kits than one need will list; the shelf is picked by hand. */
const NEED_SIZE = 100;

/** The kit's shelf card, or null while it isn't on the shelf. */
async function shelfCard(
	ctx: QueryCtx,
	kit: Doc<"kits">
): Promise<KitCard | null> {
	const listed = await listedKit(ctx, kit);
	return listed ? await kitCard(ctx, listed.kit, listed.version) : null;
}

/** The first `size` kits that are on the shelf and fit `keep`, as cards, but for what's hidden from them. */
async function cardsOf(
	ctx: QueryCtx,
	kits: AsyncIterable<Doc<"kits">>,
	size: number,
	isHidden: IsHidden,
	keep: (kit: Doc<"kits">) => boolean | Promise<boolean> = () => true
): Promise<KitCard[]> {
	const cards: KitCard[] = [];
	for await (const kit of kits) {
		const card =
			!(await isHidden(kit)) && (await keep(kit))
				? await shelfCard(ctx, kit)
				: null;
		if (card) {
			cards.push(card);
		}
		if (cards.length === size) {
			break;
		}
	}
	return cards;
}

/** The season's pick, in the order it was picked, without what left the shelf. */
async function seasonCards(
	ctx: QueryCtx,
	config: Doc<"kit_shelf_config">,
	isHidden: IsHidden
): Promise<KitCard[]> {
	const cards: KitCard[] = [];
	for (const id of config.seasonPick) {
		const kit = await ctx.db.get("kits", id);
		const card =
			kit && !(await isHidden(kit)) ? await shelfCard(ctx, kit) : null;
		if (card) {
			cards.push(card);
		}
	}
	return cards.slice(0, RAIL_SIZE);
}

/**
 * Explore's "Kits for exam season" section: the team's title and line and up
 * to ten kit cards: the season's pick, or, with none of it on the shelf, the
 * shelf in the team's order. Null hides it: kits switched off, no title set, or no kit on
 * the shelf. Nothing reads `now`; shipped apps send it.
 */
export const section = query({
	args: { now: queryNowArg },
	handler: async (ctx) => {
		const identity = await requireSignedIn(ctx);
		const config = kitsEnabled() ? await shelfConfig(ctx) : null;
		if (!config?.title) {
			return null;
		}
		const isHidden = await hiddenFrom(ctx, identity);
		const pick = await seasonCards(ctx, config, isHidden);
		const kits =
			pick.length > 0
				? pick
				: await cardsOf(ctx, inTeamOrder(ctx), RAIL_SIZE, isHidden);
		if (kits.length === 0) {
			return null;
		}
		return { kits, line: config.line, title: config.title };
	},
	returns: v.union(
		v.null(),
		v.object({
			kits: v.array(kitCardValidator),
			line: v.string(),
			title: v.string(),
		})
	),
});

const madeBy =
	(ctx: QueryCtx, ...makers: MakerType[]) =>
	async (kit: Doc<"kits">) =>
		makers.includes(await makerTypeNow(ctx, kit));

/**
 * The shelf (#1192): the need chips, and the rails under "All". The season's
 * pick goes by Explore's title; each other rail is in the team's order, but for
 * the newest, which is by when a kit was listed. Null while kits are switched
 * off.
 */
export const browse = query({
	args: {},
	handler: async (ctx) => {
		const identity = await requireSignedIn(ctx);
		if (!kitsEnabled()) {
			return null;
		}
		const isHidden = await hiddenFrom(ctx, identity);
		const config = await shelfConfig(ctx);
		const pick = config?.title ? await seasonCards(ctx, config, isHidden) : [];
		return {
			fromStudents: await cardsOf(
				ctx,
				inTeamOrder(ctx),
				RAIL_SIZE,
				isHidden,
				madeBy(ctx, "user")
			),
			fromXolacersAndPartners: await cardsOf(
				ctx,
				inTeamOrder(ctx),
				RAIL_SIZE,
				isHidden,
				madeBy(ctx, "xolacer", "partner")
			),
			needs: await activeNeeds(ctx),
			newest: await cardsOf(
				ctx,
				ctx.db
					.query("kits")
					.withIndex("by_shelf_and_listedAt", (q) => q.eq("shelf", "listed"))
					.order("desc"),
				RAIL_SIZE,
				isHidden
			),
			...(config && pick.length > 0
				? { season: { kits: pick, title: config.title } }
				: {}),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			fromStudents: v.array(kitCardValidator),
			fromXolacersAndPartners: v.array(kitCardValidator),
			needs: v.array(clientNeedValidator),
			newest: v.array(kitCardValidator),
			season: v.optional(
				v.object({ kits: v.array(kitCardValidator), title: v.string() })
			),
		})
	),
});

/**
 * One need's kits, in the team's order. Null for a need that isn't on the
 * shelf (hidden by the team, or never there), and while kits are switched off.
 */
export const forNeed = query({
	args: { need: v.string() },
	handler: async (ctx, { need }) => {
		const identity = await requireSignedIn(ctx);
		if (!kitsEnabled()) {
			return null;
		}
		const active = await activeNeeds(ctx);
		if (!active.some(({ slug }) => slug === need)) {
			return null;
		}
		return await cardsOf(
			ctx,
			inTeamOrder(ctx),
			NEED_SIZE,
			await hiddenFrom(ctx, identity),
			(kit) => kit.needs.includes(need)
		);
	},
	returns: v.union(v.null(), v.array(kitCardValidator)),
});
