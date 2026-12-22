import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	creditValidator,
	installItemValidator,
	installSourceValidator,
	kitItemValidator,
	makerTypeValidator,
	shelfStateValidator,
} from "./validators";

/**
 * Support kits (#1217). This file holds the tables the shelf, a kit's page
 * and an installed kit read; links, stats, reviews, reports, maker standing and
 * blocks join it in their own tickets, as new tables beside these (with
 * `kits.pendingReviewId` once `kit_reviews` exists).
 */
export const kitsTables = {
	/**
	 * An installed kit: one per person and kit. It holds membership (which
	 * item became which tool chain); the confirmed `tool` memory items
	 * (`source: kit`) hold the words, so edits are new tool versions.
	 */
	kit_installs: defineTable({
		/** Counted once in the kit's "answered" and "helped" (#1196). */
		countedAnswered: v.optional(v.boolean()),
		countedHelped: v.optional(v.boolean()),
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		items: v.array(installItemValidator),
		kitId: v.id("kits"),
		/** The per-kit "offer from this kit" switch, off when true (#1195). */
		offersOff: v.optional(v.boolean()),
		/**
		 * They've saved a kit remixed from this one, and its maker was told: once
		 * per person, however many they save (`./notices.ts`).
		 */
		remixNoted: v.optional(v.boolean()),
		source: v.optional(installSourceValidator),
		/** The version installed, and its number. */
		version: v.number(),
		versionId: v.id("kit_versions"),
	})
		.index("by_emotionalProfileId_and_kitId", ["emotionalProfileId", "kitId"])
		/** Your kits, newest first. */
		.index("by_emotionalProfileId_and_createdAt", [
			"emotionalProfileId",
			"createdAt",
		]),

	/** The needs admin curates. An app hides a slug it doesn't know. */
	kit_needs: defineTable({
		active: v.boolean(),
		label: v.string(),
		order: v.number(),
		slug: v.string(),
		updatedAt: v.number(),
		updatedBy: v.string(),
	}).index("by_slug", ["slug"]),

	/**
	 * In-app notes about a kit, never pushed (`./notices.ts`). It says nothing of
	 * who did it. Later kinds (review news, a takedown) widen `kind`.
	 */
	kit_notices: defineTable({
		createdAt: v.number(),
		/** Who reads it. */
		emotionalProfileId: v.id("emotional_profiles"),
		/** `remixed`: someone made their own kit from this one (#1239). */
		kind: v.literal("remixed"),
		kitId: v.id("kits"),
		seenAt: v.optional(v.number()),
	}).index("by_emotionalProfileId_and_seenAt", [
		"emotionalProfileId",
		"seenAt",
	]),

	/**
	 * A purge in progress (#1236): what uninstall, removing an item, the data
	 * wipe and account deletion leave to scheduled batches once the installed
	 * copy (or its item) is gone from their kits (`./purge.ts`). Deleted when done.
	 */
	kit_purges: defineTable({
		/** Set once every tool is gone: the follow-up card page reached. */
		cardsCursor: v.optional(v.string()),
		/** Removing one item: its tool chain only, so a re-added item is spared. */
		chainId: v.optional(v.id("memory_items")),
		createdAt: v.number(),
		/** The tool versions deleted so far, for clearing cards that name them. */
		deleted: v.array(v.id("memory_items")),
		emotionalProfileId: v.id("emotional_profiles"),
		/**
		 * The installed copy, already deleted, as kit tools' `source.installId`
		 * holds it: every kit tool with this id goes.
		 */
		installId: v.string(),
		/** Removing one item: only its tools. */
		itemKey: v.optional(v.string()),
		phase: v.union(v.literal("tools"), v.literal("cards")),
		/** A whole install's next page of kit tools, while phase is "tools". */
		toolsCursor: v.optional(v.string()),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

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
		/** The kit it was remixed from; read only through `./remix.ts`. */
		remixOfKitId: v.optional(v.id("kits")),
		shelf: shelfStateValidator,
		/** The team's order on the shelf; lower first. */
		shelfRank: v.optional(v.number()),
		withdrawnAt: v.optional(v.number()),
	})
		.index("by_shelf_and_rank", ["shelf", "shelfRank"])
		.index("by_maker", ["makerUserId"])
		.index("by_maker_and_shelf", ["makerUserId", "shelf"]),
};
