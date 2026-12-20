import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	creditValidator,
	kitItemValidator,
	makerTypeValidator,
	shelfStateValidator,
} from "./validators";

/**
 * Support kits (#1217). This file holds the four tables the shelf and a kit's
 * page read; installs, links, stats, reviews, reports, maker standing, blocks
 * and notices join it in their own tickets, as new tables beside these (with
 * `kits.pendingReviewId` once `kit_reviews` exists).
 */
export const kitsTables = {
	/** The needs admin curates. An app hides a slug it doesn't know. */
	kit_needs: defineTable({
		active: v.boolean(),
		label: v.string(),
		order: v.number(),
		slug: v.string(),
		updatedAt: v.number(),
		updatedBy: v.string(),
	}).index("by_slug", ["slug"]),

	/** One document: Explore's section title and line, and the season's pick. */
	kit_shelf_config: defineTable({
		line: v.string(),
		seasonPick: v.array(v.id("kits")),
		title: v.string(),
		updatedAt: v.number(),
		updatedBy: v.string(),
	}),

	/**
	 * Immutable snapshots of a kit. Items carry a stable `itemKey` so an
	 * installed copy's per-item edits merge across versions.
	 */
	kit_versions: defineTable({
		coverKey: v.string(),
		createdAt: v.number(),
		forWhen: v.string(),
		items: v.array(kitItemValidator),
		kitId: v.id("kits"),
		language: v.string(),
		name: v.string(),
		needs: v.array(v.string()),
		number: v.number(),
	}).index("by_kit_and_number", ["kitId", "number"]),
	/**
	 * A kit's identity and state. State is separate fields, not one enum: the
	 * label "Kits you made" shows (draft, link only, in review …) is derived.
	 */
	kits: defineTable({
		coverKey: v.string(),
		createdAt: v.number(),
		credit: v.optional(creditValidator),
		liveVersionId: v.optional(v.id("kit_versions")),
		makerType: makerTypeValidator,
		/** Empty for team and partner kits. Never reaches a client. */
		makerUserId: v.optional(v.id("emotional_profiles")),
		/**
		 * Curated need slugs (1–3): the source of truth every read uses. The team
		 * re-tags them here without a new version (#1237).
		 */
		needs: v.array(v.string()),
		pendingVersionId: v.optional(v.id("kit_versions")),
		remixOfKitId: v.optional(v.id("kits")),
		shelf: shelfStateValidator,
		/** The team's order on the shelf; lower first. */
		shelfRank: v.optional(v.number()),
		withdrawnAt: v.optional(v.number()),
	})
		.index("by_shelf_and_rank", ["shelf", "shelfRank"])
		.index("by_maker", ["makerUserId"]),
};
