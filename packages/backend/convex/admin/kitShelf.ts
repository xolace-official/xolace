import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { curatedNeeds, inTeamOrder, shelfConfig } from "../kits/curation";
import { listedKit } from "../kits/read";
import {
	changeValidator,
	creditValidator,
	makerTypeValidator,
} from "../kits/validators";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { KIT_LIMITS, KIT_SHELF_LIMITS } from "../lib/shared";
import { ADMIN_LIST_LIMIT, assertSlug } from "./edits";
import { isEntered } from "./enteredKit";

/**
 * Admin's Shelf screen (#1237, #1228): the order, the season's pick, Explore's
 * title and line, the needs, and which needs a kit is under. Never a kit's
 * words, which are its maker's, and never who installed one.
 */

const refuse = (message: string) =>
	new ConvexError({ code: "invalid_args", message });

const shelfKitValidator = v.object({
	credit: v.optional(creditValidator),
	id: v.id("kits"),
	makerType: makerTypeValidator,
	name: v.string(),
	/** Slugs, hidden needs too. */
	needs: v.array(v.string()),
	/** False until the team gives it a place: it comes after the ones that have one. */
	placed: v.boolean(),
});

const needValidator = v.object({
	active: v.boolean(),
	label: v.string(),
	slug: v.string(),
	updatedAt: v.number(),
	updatedBy: v.string(),
});

const seasonKitValidator = v.object({
	id: v.id("kits"),
	name: v.string(),
	/** Off the shelf, it keeps its place in the pick but the app leaves it out. */
	onShelf: v.boolean(),
});

async function seasonPick(ctx: QueryCtx, ids: readonly Id<"kits">[]) {
	const pick: Infer<typeof seasonKitValidator>[] = [];
	for (const id of ids) {
		const kit = await ctx.db.get("kits", id);
		const version = kit?.liveVersionId
			? await ctx.db.get("kit_versions", kit.liveVersionId)
			: null;
		if (kit && version) {
			pick.push({
				id,
				name: version.name,
				onShelf: kit.shelf === "listed" && !kit.nothingLeft,
			});
		}
	}
	return pick;
}

/** Everything the Shelf screen edits, each with who set it last and when. */
export const get = adminQuery({
	args: {},
	handler: async (ctx) => {
		const kits: Infer<typeof shelfKitValidator>[] = [];
		for await (const kit of inTeamOrder(ctx)) {
			const listed = await listedKit(ctx, kit);
			if (listed) {
				kits.push({
					...(kit.credit ? { credit: kit.credit } : {}),
					id: kit._id,
					makerType: kit.makerType,
					name: listed.version.name,
					needs: kit.needs,
					placed: kit.shelfRank !== undefined,
				});
			}
			if (kits.length === ADMIN_LIST_LIMIT) {
				break;
			}
		}
		const config = await shelfConfig(ctx);
		return {
			kits,
			needs: (await curatedNeeds(ctx)).map(
				({ active, label, slug, updatedAt, updatedBy }) => ({
					active,
					label,
					slug,
					updatedAt,
					updatedBy,
				})
			),
			...(config?.orderChange ? { orderChange: config.orderChange } : {}),
			season: {
				...(config?.seasonPickChange
					? { change: config.seasonPickChange }
					: {}),
				kits: await seasonPick(ctx, config?.seasonPick ?? []),
			},
			section: config?.title
				? {
						change: { at: config.updatedAt, by: config.updatedBy },
						line: config.line,
						title: config.title,
					}
				: null,
		};
	},
	returns: v.object({
		kits: v.array(shelfKitValidator),
		needs: v.array(needValidator),
		orderChange: v.optional(changeValidator),
		season: v.object({
			change: v.optional(changeValidator),
			kits: v.array(seasonKitValidator),
		}),
		/** Null until a title is written: Explore shows no kits section. */
		section: v.union(
			v.null(),
			v.object({
				change: changeValidator,
				line: v.string(),
				title: v.string(),
			})
		),
	}),
});

type Config = Pick<
	Doc<"kit_shelf_config">,
	| "line"
	| "orderChange"
	| "seasonPick"
	| "seasonPickChange"
	| "title"
	| "updatedAt"
	| "updatedBy"
>;

/** Writes part of the one config document, making it the first time. */
async function configure(
	ctx: MutationCtx,
	by: string,
	fields: Partial<Config>
): Promise<void> {
	const config = await shelfConfig(ctx);
	if (config) {
		await ctx.db.patch("kit_shelf_config", config._id, fields);
		return;
	}
	await ctx.db.insert("kit_shelf_config", {
		line: "",
		seasonPick: [],
		title: "",
		updatedAt: Date.now(),
		updatedBy: by,
		...fields,
	});
}

function assertUnique(values: readonly string[], what: string) {
	if (new Set(values).size !== values.length) {
		throw refuse(`The same ${what} is in the list twice`);
	}
}

/** A line of the team's, trimmed: refused empty or past `max` characters. */
function lineOf(text: string, what: string, max: number): string {
	const line = text.trim();
	if (line.length === 0 || line.length > max) {
		throw refuse(`${what} needs 1 to ${max} characters`);
	}
	return line;
}

/**
 * Puts the shelf in this order. A kit listed while the admin was dragging, so
 * not in `kitIds`, keeps its place after these; one that left the shelf
 * meanwhile is passed over.
 */
export const setOrder = adminMutation({
	args: { kitIds: v.array(v.id("kits")) },
	handler: async (ctx, { kitIds }) => {
		assertUnique(kitIds, "kit");
		const listed = new Map<Id<"kits">, Doc<"kits">>();
		for await (const kit of inTeamOrder(ctx)) {
			listed.set(kit._id, kit);
		}
		const given = new Set(kitIds);
		const placedSince = [...listed.values()].filter(
			(kit) => !given.has(kit._id) && kit.shelfRank !== undefined
		);
		const order = [
			...kitIds.flatMap((id) => listed.get(id) ?? []),
			...placedSince,
		];
		for (const [shelfRank, kit] of order.entries()) {
			if (kit.shelfRank !== shelfRank) {
				await ctx.db.patch("kits", kit._id, { shelfRank });
			}
		}
		const by = ctx.identity.subject;
		await configure(ctx, by, { orderChange: { at: Date.now(), by } });
		return null;
	},
	returns: v.null(),
});

/**
 * The season's pick, in this order; empty for none, and Explore's section shows
 * the shelf instead. A kit joins it only from the shelf; one that has left the
 * shelf since may stay, for when it's back.
 */
export const setSeasonPick = adminMutation({
	args: { kitIds: v.array(v.id("kits")) },
	handler: async (ctx, { kitIds }) => {
		assertUnique(kitIds, "kit");
		if (kitIds.length > KIT_SHELF_LIMITS.kitsPerRail) {
			throw refuse(
				`The season's pick holds up to ${KIT_SHELF_LIMITS.kitsPerRail} kits`
			);
		}
		const picked = new Set((await shelfConfig(ctx))?.seasonPick);
		for (const id of kitIds) {
			const kit = await ctx.db.get("kits", id);
			if (!(picked.has(id) || kit?.shelf === "listed")) {
				throw refuse("Only a kit on the shelf can join the season's pick");
			}
		}
		const by = ctx.identity.subject;
		await configure(ctx, by, {
			seasonPick: kitIds,
			seasonPickChange: { at: Date.now(), by },
		});
		return null;
	},
	returns: v.null(),
});

/** Explore's section title and line. The season's pick goes by the title too. */
export const setSection = adminMutation({
	args: { line: v.string(), title: v.string() },
	handler: async (ctx, args) => {
		const by = ctx.identity.subject;
		await configure(ctx, by, {
			line: lineOf(args.line, "The line", KIT_SHELF_LIMITS.lineMaxChars),
			title: lineOf(args.title, "The title", KIT_SHELF_LIMITS.titleMaxChars),
			updatedAt: Date.now(),
			updatedBy: by,
		});
		return null;
	},
	returns: v.null(),
});

const needLabel = (label: string) =>
	lineOf(label, "A need", KIT_SHELF_LIMITS.needLabelMaxChars);

/** Adds a need, last. Its slug is for good: kits are tagged with it. */
export const addNeed = adminMutation({
	args: { label: v.string(), slug: v.string() },
	handler: async (ctx, { label, slug }) => {
		assertSlug(slug);
		const needs = await curatedNeeds(ctx);
		if (needs.some((need) => need.slug === slug)) {
			throw refuse(`There is already a need "${slug}"`);
		}
		await ctx.db.insert("kit_needs", {
			active: true,
			label: needLabel(label),
			order: Math.max(-1, ...needs.map((need) => need.order)) + 1,
			slug,
			updatedAt: Date.now(),
			updatedBy: ctx.identity.subject,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Renames a need, or hides it or brings it back. Hidden, it's gone from the
 * shelf, the kits under it and the kit maker, whose kits keep the tag.
 */
export const updateNeed = adminMutation({
	args: {
		active: v.optional(v.boolean()),
		label: v.optional(v.string()),
		slug: v.string(),
	},
	handler: async (ctx, { active, label, slug }) => {
		const need = (await curatedNeeds(ctx)).find((n) => n.slug === slug);
		if (!need) {
			throw refuse(`There is no need "${slug}"`);
		}
		await ctx.db.patch("kit_needs", need._id, {
			...(active === undefined ? {} : { active }),
			...(label === undefined ? {} : { label: needLabel(label) }),
			updatedAt: Date.now(),
			updatedBy: ctx.identity.subject,
		});
		return null;
	},
	returns: v.null(),
});

/** Puts the needs in this order; one added meanwhile keeps its place after them. */
export const setNeedOrder = adminMutation({
	args: { slugs: v.array(v.string()) },
	handler: async (ctx, { slugs }) => {
		assertUnique(slugs, "need");
		const needs = await curatedNeeds(ctx);
		const bySlug = new Map(needs.map((need) => [need.slug, need]));
		const given = new Set(slugs);
		const ordered = [
			...slugs.flatMap((slug) => bySlug.get(slug) ?? []),
			...needs.filter((need) => !given.has(need.slug)),
		];
		for (const [order, need] of ordered.entries()) {
			if (need.order !== order) {
				await ctx.db.patch("kit_needs", need._id, {
					order,
					updatedAt: Date.now(),
					updatedBy: ctx.identity.subject,
				});
			}
		}
		return null;
	},
	returns: v.null(),
});

/** One to three needs, each once and on the shelf, but for hidden ones the kit is under. */
export async function assertNeeds(
	ctx: QueryCtx,
	needs: readonly string[],
	under: readonly string[]
): Promise<void> {
	assertUnique(needs, "need");
	if (
		needs.length < KIT_LIMITS.needsMin ||
		needs.length > KIT_LIMITS.needsMax
	) {
		throw refuse(
			`A kit is under ${KIT_LIMITS.needsMin} to ${KIT_LIMITS.needsMax} needs`
		);
	}
	const curated = new Map(
		(await curatedNeeds(ctx)).map((need) => [need.slug, need])
	);
	for (const slug of needs) {
		if (!(curated.get(slug)?.active || under.includes(slug))) {
			throw refuse(`"${slug}" isn't a need on the shelf`);
		}
	}
}

/**
 * Puts a kit on the shelf under other needs, without a new version or a new
 * review: needs are the team's list, not the maker's words (#1228). Audited. A
 * hidden need stays only where the kit already has it. A team or partner kit's
 * version that isn't on the shelf yet takes them too, waiting or sent back for
 * changes, or approving it or the next one would undo this (#1246).
 */
export const retagKit = adminMutation({
	args: { kitId: v.id("kits"), needs: v.array(v.string()) },
	handler: async (ctx, { kitId, needs }) => {
		const kit = await ctx.db.get("kits", kitId);
		if (kit?.shelf !== "listed") {
			throw refuse("This kit isn't on the shelf anymore");
		}
		await assertNeeds(ctx, needs, kit.needs);
		if (needs.join() === kit.needs.join()) {
			return null;
		}
		await ctx.db.patch("kits", kitId, { needs });
		if (isEntered(kit) && kit.pendingVersionId) {
			await ctx.db.patch("kit_versions", kit.pendingVersionId, { needs });
		}
		await ctx.db.insert("admin_audit_log", {
			action: "kit_needs_retag",
			adminClerkUserId: ctx.identity.subject,
			at: Date.now(),
			kitId,
			kitNeeds: { from: kit.needs, to: needs },
		});
		return null;
	},
	returns: v.null(),
});
