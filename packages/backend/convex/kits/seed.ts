import { ConvexError, type Infer, type ObjectType, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { contentAvailable } from "./content";
import { type KitItem, plainActionValidator } from "./validators";

/**
 * Seeds a team kit onto the shelf, by hand on a dev deployment (`convex run
 * kits/seed:seedTeamKit`), without the review an entered one waits for (#1246).
 * A ready-made set of partner kits is `./seedPartnerKits.ts`. Items
 * name their content by keys that are the same on every deployment, never a
 * database id, and the seed refuses a key this deployment doesn't have.
 * `madeBy` makes it a person's kit instead, to try blocking its maker (#1253).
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

export const SEEDED_BY = "seed";
const MIN_ITEMS = 3;
const MAX_ITEMS = 8;
/** More than the curated list of needs will ever hold. */
const MAX_NEEDS = 500;

function refuse(message: string): never {
	throw new ConvexError({ code: "invalid_seed", message });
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
	if (!(await contentAvailable(ctx, item))) {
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

const seedKitFields = {
	coverKey: v.string(),
	forWhen: v.string(),
	items: v.array(seedItemValidator),
	name: v.string(),
	needs: v.array(v.object({ label: v.string(), slug: v.string() })),
	shelfRank: v.optional(v.number()),
};
export type SeedKit = ObjectType<typeof seedKitFields>;

/** Puts a kit on the shelf, listed as if reviewed, credited to `maker`. */
export async function shelveKit(
	ctx: MutationCtx,
	kit: SeedKit,
	maker: Pick<Doc<"kits">, "credit" | "makerType" | "makerUserId">
): Promise<Id<"kits">> {
	if (kit.items.length < MIN_ITEMS || kit.items.length > MAX_ITEMS) {
		refuse(`A kit holds ${MIN_ITEMS} to ${MAX_ITEMS} items.`);
	}
	const now = Date.now();
	const items: KitItem[] = [];
	for (const item of kit.items) {
		items.push(await toKitItem(ctx, item));
	}
	for (const need of kit.needs) {
		await upsertNeed(ctx, need, now);
	}
	const needs = kit.needs.map((n) => n.slug);
	const kitId = await ctx.db.insert("kits", {
		...maker,
		coverKey: kit.coverKey,
		createdAt: now,
		listedAt: now,
		needs,
		shelf: "listed",
		shelfRank: kit.shelfRank,
	});
	const versionId = await ctx.db.insert("kit_versions", {
		coverKey: kit.coverKey,
		createdAt: now,
		forWhen: kit.forWhen,
		items,
		kitId,
		language: "en",
		name: kit.name,
		needs,
		number: 1,
		reviewedAt: now,
	});
	await ctx.db.patch("kits", kitId, { liveVersionId: versionId });
	return kitId;
}

export const seedTeamKit = internalMutation({
	args: {
		...seedKitFields,
		madeBy: v.optional(
			v.object({ firstName: v.string(), profileId: v.id("emotional_profiles") })
		),
		/** Puts the kit in Explore's section with this title and line. */
		section: v.optional(v.object({ line: v.string(), title: v.string() })),
	},
	handler: async (ctx, { madeBy, section, ...kit }) => {
		const kitId = await shelveKit(
			ctx,
			kit,
			madeBy
				? {
						credit: { firstName: madeBy.firstName, kind: "person" },
						makerType: "user",
						makerUserId: madeBy.profileId,
					}
				: { credit: { kind: "team" }, makerType: "team" }
		);
		if (section) {
			await pickForSection(ctx, kitId, section, Date.now());
		}
		return kitId;
	},
	returns: v.id("kits"),
});
