import { ConvexError, type Infer, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { SPECIALTIES } from "../lib/specialties";
import { type KitItem, plainActionValidator } from "./validators";

/**
 * Seeds a team kit onto the shelf, by hand on a dev deployment (`convex run
 * kits/seed:seedTeamKit`), until admin's "enter a kit" (#1238) does it. Items
 * name their content by keys that are the same on every deployment, never a
 * database id, and the seed refuses a key this deployment doesn't have.
 */

const seedItemValidator = v.object({
	/** Plain items only: a timer's minutes or a reach out slot. */
	action: v.optional(plainActionValidator),
	/** Exercise title, track or read slug, or specialty slug. */
	contentKey: v.optional(v.string()),
	howToTell: v.string(),
	kind: v.union(
		v.literal("exercise"),
		v.literal("track"),
		v.literal("read"),
		v.literal("xolacer"),
		v.literal("vent"),
		v.literal("reflection"),
		v.literal("plain")
	),
	name: v.string(),
	note: v.optional(v.string()),
	steps: v.array(v.string()),
	whenToUse: v.string(),
});
type SeedItem = Infer<typeof seedItemValidator>;

const SEEDED_BY = "seed";
const MIN_ITEMS = 3;
const MAX_ITEMS = 8;
/** More than the curated list of needs will ever hold. */
const MAX_NEEDS = 500;

function refuse(message: string): never {
	throw new ConvexError({ code: "invalid_seed", message });
}

async function contentExists(
	ctx: MutationCtx,
	kind: SeedItem["kind"],
	key: string
): Promise<boolean> {
	if (kind === "exercise") {
		return (
			(await ctx.db
				.query("exercises")
				.withIndex("by_title", (q) => q.eq("title", key))
				.first()) !== null
		);
	}
	if (kind === "track") {
		return (
			(await ctx.db
				.query("audio_tracks")
				.withIndex("by_slug", (q) => q.eq("slug", key))
				.first()) !== null
		);
	}
	if (kind === "read") {
		return (
			(await ctx.db
				.query("library_entries")
				.withIndex("by_slug", (q) => q.eq("slug", key))
				.first()) !== null
		);
	}
	return SPECIALTIES.some((s) => s.slug === key);
}

async function toKitItem(ctx: MutationCtx, item: SeedItem): Promise<KitItem> {
	const text = {
		draftedBy: "maker" as const,
		howToTell: item.howToTell,
		itemKey: crypto.randomUUID(),
		name: item.name,
		steps: item.steps,
		whenToUse: item.whenToUse,
		...(item.note ? { note: item.note } : {}),
	};
	if (item.kind === "plain") {
		return item.action
			? { ...text, action: item.action, kind: "plain" }
			: { ...text, kind: "plain" };
	}
	if (item.kind === "vent" || item.kind === "reflection") {
		return { ...text, kind: item.kind };
	}
	if (!item.contentKey) {
		refuse(`A ${item.kind} item needs its content key.`);
	}
	if (!(await contentExists(ctx, item.kind, item.contentKey))) {
		refuse(`No ${item.kind} "${item.contentKey}" on this deployment.`);
	}
	return { ...text, contentKey: item.contentKey, kind: item.kind };
}

/** Adds a need the shelf doesn't have yet, after the ones it has. */
async function upsertNeed(
	ctx: MutationCtx,
	need: { label: string; slug: string },
	now: number
): Promise<void> {
	const existing = await ctx.db
		.query("kit_needs")
		.withIndex("by_slug", (q) => q.eq("slug", need.slug))
		.first();
	if (existing) {
		return;
	}
	// The curated list stays small (a few dozen needs), so counting it is cheap.
	const order = (await ctx.db.query("kit_needs").take(MAX_NEEDS)).length;
	await ctx.db.insert("kit_needs", {
		active: true,
		label: need.label,
		order,
		slug: need.slug,
		updatedAt: now,
		updatedBy: SEEDED_BY,
	});
}

async function pickForSection(
	ctx: MutationCtx,
	kitId: Id<"kits">,
	section: { line: string; title: string },
	now: number
): Promise<void> {
	const config = await ctx.db.query("kit_shelf_config").first();
	if (!config) {
		await ctx.db.insert("kit_shelf_config", {
			...section,
			seasonPick: [kitId],
			updatedAt: now,
			updatedBy: SEEDED_BY,
		});
		return;
	}
	await ctx.db.patch("kit_shelf_config", config._id, {
		...section,
		seasonPick: [...config.seasonPick, kitId],
		updatedAt: now,
		updatedBy: SEEDED_BY,
	});
}

export const seedTeamKit = internalMutation({
	args: {
		coverKey: v.string(),
		forWhen: v.string(),
		items: v.array(seedItemValidator),
		name: v.string(),
		needs: v.array(v.object({ label: v.string(), slug: v.string() })),
		/** Puts the kit in Explore's section with this title and line. */
		section: v.optional(v.object({ line: v.string(), title: v.string() })),
		shelfRank: v.optional(v.number()),
	},
	handler: async (ctx, args) => {
		if (args.items.length < MIN_ITEMS || args.items.length > MAX_ITEMS) {
			refuse(`A kit holds ${MIN_ITEMS} to ${MAX_ITEMS} items.`);
		}
		const now = Date.now();
		const items: KitItem[] = [];
		for (const item of args.items) {
			items.push(await toKitItem(ctx, item));
		}
		for (const need of args.needs) {
			await upsertNeed(ctx, need, now);
		}
		const needs = args.needs.map((n) => n.slug);
		const kitId = await ctx.db.insert("kits", {
			coverKey: args.coverKey,
			createdAt: now,
			credit: { kind: "team" },
			makerType: "team",
			needs,
			shelf: "listed",
			shelfRank: args.shelfRank,
		});
		const versionId = await ctx.db.insert("kit_versions", {
			coverKey: args.coverKey,
			createdAt: now,
			forWhen: args.forWhen,
			items,
			kitId,
			language: "en",
			name: args.name,
			needs,
			number: 1,
		});
		await ctx.db.patch("kits", kitId, { liveVersionId: versionId });
		if (args.section) {
			await pickForSection(ctx, kitId, args.section, now);
		}
		return kitId;
	},
	returns: v.id("kits"),
});
