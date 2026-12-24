import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	changeValidator,
	creditValidator,
	installItemValidator,
	installSourceValidator,
	kitItemValidator,
	makerTypeValidator,
	partnerApprovalValidator,
	reportCaseStateValidator,
	reportReasonValidator,
	reportSurfaceValidator,
	reviewKindValidator,
	reviewNoticeValidator,
	reviewReasonValidator,
	reviewStateValidator,
	roundedNumbers,
	shelfStateValidator,
	standingNoticeValidator,
	takedownReasonValidator,
	watchFlagValidator,
	whyReasonValidator,
} from "./validators";

/**
 * Support kits (#1217). This file holds the tables the shelf, a kit's page
 * and an installed kit read, its reviews, its reports, who blocked its maker and
 * its numbers.
 */
export const kitsTables = {
	/**
	 * Each time a kit was delisted (#1247), by the team or by a serious report:
	 * how many a maker had in 90 days, and how a relisting puts the kit back
	 * (`./delist.ts`). Kept once it's over.
	 */
	kit_delistings: defineTable({
		/** The admin who delisted it or upheld the report, by Clerk id. Unset while only a report has. */
		admin: v.optional(v.string()),
		at: v.number(),
		/** What waited in the Queue when it was delisted: it waits again once relisted. */
		calledOffReviewId: v.optional(v.id("kit_reviews")),
		/** A report did it and the team found nothing wrong: it never counts. */
		dismissed: v.optional(v.literal(true)),
		/** Set once the kit is back, relisted or fixed, or taken down. */
		endedAt: v.optional(v.number()),
		/**
		 * It only followed the takedown of a kit this one was made from (`reach`,
		 * `./takedown.ts`): never counted against its maker.
		 */
		followed: v.optional(v.literal(true)),
		/** Where the kit was, and goes back to: `none` was shared by link. */
		from: v.union(v.literal("none"), v.literal("listed")),
		kitId: v.id("kits"),
		makerUserId: v.optional(v.id("emotional_profiles")),
		/** What to fix, in the admin's words to its maker. */
		note: v.optional(v.string()),
		reason: v.optional(whyReasonValidator),
		/** Its place in the team's order, to give it back. */
		shelfRank: v.optional(v.number()),
		/** The item takedown behind it (#1248): off the shelf until a version without that item. */
		takedownId: v.optional(v.id("kit_takedowns")),
	}).index("by_makerUserId_and_at", ["makerUserId", "at"]),

	/** Kits someone reported and asked not to see on the shelf again (#1247). */
	kit_hides: defineTable({
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		kitId: v.id("kits"),
	}).index("by_emotionalProfileId_and_kitId", ["emotionalProfileId", "kitId"]),

	/**
	 * An installed kit: one per person and kit. It holds membership (which
	 * item became which tool chain); the confirmed `tool` memory items
	 * (`source: kit`) hold the words, so edits are new tool versions.
	 */
	kit_installs: defineTable({
		/** Already counted in the kit's numbers (`./stats.ts`): once per person. */
		countedAnswered: v.optional(v.boolean()),
		/** The items they said they felt worse after, by key. */
		countedHeavierItems: v.optional(v.array(v.string())),
		countedHelped: v.optional(v.boolean()),
		countedNotHelped: v.optional(v.boolean()),
		createdAt: v.number(),
		emotionalProfileId: v.id("emotional_profiles"),
		items: v.array(installItemValidator),
		kitId: v.id("kits"),
		/** The link they last added it by, if any: an item added back comes from what it opens. */
		linkId: v.optional(v.id("kit_links")),
		/** The per-kit "offer from this kit" switch, off when true (#1195). */
		offersOff: v.optional(v.boolean()),
		/**
		 * They've saved a kit remixed from this one: counted once per person,
		 * however many they save (`countRemix`).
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
		])
		/** Everyone's copies of a kit, for a takedown to purge (`./takedown.ts`). */
		.index("by_kitId", ["kitId"]),
	/**
	 * A kit's share link (#1240): one opaque id, at most one open per kit, the
	 * same for everyone who sends it. A delisting leaves the row open (the read
	 * checks the kit's state); a withdrawal or takedown closes it for good, and
	 * sharing again makes a new row. Read only through `./links.ts`.
	 */
	kit_links: defineTable({
		closedAt: v.optional(v.number()),
		createdAt: v.number(),
		kitId: v.id("kits"),
		/**
		 * The version its maker last sent, checked and agreed to: what the link of
		 * a kit off the shelf opens. Unset while only a shelf kit's.
		 */
		sentVersionId: v.optional(v.id("kit_versions")),
		shareId: v.string(),
	})
		.index("by_shareId", ["shareId"])
		.index("by_kitId_and_closedAt", ["kitId", "closedAt"]),

	/** Makers someone blocked (#1253): theirs alone, and never told to the maker. */
	kit_maker_blocks: defineTable({
		blockerId: v.id("emotional_profiles"),
		createdAt: v.number(),
		/**
		 * Every kit they did it from: always covered, and where they can unblock.
		 * `undoId` names that one time, for its Undo.
		 */
		from: v.array(v.object({ kitId: v.id("kits"), undoId: v.string() })),
		makerUserId: v.id("emotional_profiles"),
	})
		.index("by_blockerId_and_makerUserId", ["blockerId", "makerUserId"])
		.index("by_makerUserId", ["makerUserId"]),

	/**
	 * A maker whose shelf submissions are paused (#1193): `pausedAt` set, with no
	 * end, until an admin lifts it. Read and written in `./standing.ts`.
	 */
	kit_maker_standing: defineTable({
		emotionalProfileId: v.id("emotional_profiles"),
		/** When an admin last lifted a pause (#1248): no delisting before it counts any more. */
		liftedAt: v.optional(v.number()),
		pausedAt: v.optional(v.number()),
		/** The admin's Clerk id; unset when the rules paused them. */
		pausedBy: v.optional(v.string()),
		/** Which rule paused them, when none of the team did. */
		pausedFor: v.optional(v.literal("delistings")),
	}).index("by_emotionalProfileId", ["emotionalProfileId"]),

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
	 * In-app notes about a kit (`./notices.ts`). A remix's says nothing of who made
	 * it.
	 */
	kit_notices: defineTable({
		createdAt: v.number(),
		/** The delisting it tells of: its reason and note are read from there. */
		delistingId: v.optional(v.id("kit_delistings")),
		/** Who reads it. */
		emotionalProfileId: v.id("emotional_profiles"),
		/**
		 * `remixed`: someone made their own kit from this one, and it's on the
		 * shelf (#1239, #1254).
		 * `first_numbers`: its numbers show for the first time (#1254). The others
		 * are what a review of it decided (#1244, #1245), what came of a report
		 * (#1247), whose reader may be the one who sent it, or a takedown (#1248),
		 * whose reader may be anyone who had a copy.
		 */
		kind: v.union(
			v.literal("remixed"),
			v.literal("first_numbers"),
			reviewNoticeValidator,
			standingNoticeValidator
		),
		kitId: v.id("kits"),
		/** The review it tells of: its reason and note are read from there. */
		reviewId: v.optional(v.id("kit_reviews")),
		seenAt: v.optional(v.number()),
		/** To its maker, the takedown it tells of: its reason and note are read from there. */
		takedownId: v.optional(v.id("kit_takedowns")),
		/** The version they reported or had, which names the kit: its maker's may be unsent. */
		versionId: v.optional(v.id("kit_versions")),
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
		/** The takedown it's part of (#1248), finished once none of its purges is left. */
		takedownId: v.optional(v.id("kit_takedowns")),
		/** A whole install's next page of kit tools, while phase is "tools". */
		toolsCursor: v.optional(v.string()),
	})
		.index("by_emotionalProfileId", ["emotionalProfileId"])
		.index("by_takedownId", ["takedownId"]),

	/**
	 * The reports of one kit that are decided together (#1247): at most one open
	 * per kit (`./reportCases.ts`).
	 */
	kit_report_cases: defineTable({
		decidedAt: v.optional(v.number()),
		/** The admin's Clerk id. */
		decidedBy: v.optional(v.string()),
		dueAt: v.number(),
		kitId: v.id("kits"),
		/** It was on the shelf as it was first reported, wherever it is once decided. */
		onShelf: v.optional(v.literal(true)),
		openedAt: v.number(),
		/** One of its reports has a serious reason: the kit is off the shelf meanwhile. */
		serious: v.boolean(),
		state: reportCaseStateValidator,
	})
		.index("by_state_and_serious_and_dueAt", ["state", "serious", "dueAt"])
		.index("by_kitId_and_openedAt", ["kitId", "openedAt"])
		.index("by_kitId_and_state", ["kitId", "state"]),

	/**
	 * One report of a kit (#1247): one per person while its case is open, any
	 * number from the web, where nobody is signed in.
	 */
	kit_reports: defineTable({
		caseId: v.id("kit_report_cases"),
		createdAt: v.number(),
		/** From the web, to answer them. Deleted once the case is decided. */
		email: v.optional(v.string()),
		/** Set once the case is decided and whoever sent it was told. */
		handledAt: v.optional(v.number()),
		/** From the web, deleted with the email. */
		note: v.optional(v.string()),
		reason: reportReasonValidator,
		/** Never reaches a client or admin; unset from the web and once erased. */
		reporterId: v.optional(v.id("emotional_profiles")),
		/** With `something_else`: "Selling something or spam". */
		spam: v.optional(v.literal(true)),
		surface: reportSurfaceValidator,
		/** The version they had in front of them. */
		versionId: v.id("kit_versions"),
	})
		.index("by_caseId_and_handledAt", ["caseId", "handledAt"])
		.index("by_reporterId_and_caseId", ["reporterId", "caseId"]),

	/**
	 * One submission to the shelf, or one appeal, and what was decided (#1193): the
	 * record is the audit. One of kind `content_gone` nobody sent: the server opened
	 * it (`./goneContent.ts`). It holds the version it was made for, which is what the reviewer sees
	 * and what an approval lists. One its maker takes back stays, since staff may
	 * have read it; a decided one outlives its maker's account without them
	 * (`./reviewErasure.ts`).
	 */
	kit_reviews: defineTable({
		/** What the maker wrote on an appeal: for staff alone, gone with their data. */
		appealNote: v.optional(v.string()),
		/** Set on an appeal (#1245): the rejection it asks to look at again. */
		appealOf: v.optional(v.id("kit_reviews")),
		/** Taken back by a delisting, not by its maker: an appeal still counts as unused. */
		calledOff: v.optional(v.literal(true)),
		/** The wording of the three consents they gave, as submitted; unset on `content_gone`. */
		consentVersion: v.optional(v.string()),
		/** What the shelf will credit; the kit takes it on approval. */
		credit: v.optional(creditValidator),
		decidedAt: v.optional(v.number()),
		/** The reviewer's Clerk id. */
		decidedBy: v.optional(v.string()),
		/** When a decision is due: the Queue's order. */
		dueAt: v.number(),
		/** The admin who entered a team or partner kit (#1246), by Clerk id. */
		enteredBy: v.optional(v.string()),
		/** On `content_gone`: the items, by key, whose content is gone. */
		goneItems: v.optional(v.array(v.string())),
		/** Unset on a kit's first way onto the shelf; an appeal has its rejection's. */
		kind: v.optional(reviewKindValidator),
		kitId: v.id("kits"),
		makerType: makerTypeValidator,
		/** Whose kit it is. Never reaches a client app. */
		makerUserId: v.optional(v.id("emotional_profiles")),
		/** The reviewer's words to the maker. */
		note: v.optional(v.string()),
		/** On a partner's kit: that they approved this wording in writing (#1246). */
		partnerApproval: v.optional(partnerApprovalValidator),
		reason: v.optional(reviewReasonValidator),
		/** The version of the review rules it was decided against. */
		rulesVersion: v.optional(v.string()),
		state: reviewStateValidator,
		submittedAt: v.number(),
		versionId: v.id("kit_versions"),
	})
		.index("by_state_and_dueAt", ["state", "dueAt"])
		/** One waiting per maker, and their past reviews. */
		.index("by_makerUserId_and_state", ["makerUserId", "state"])
		.index("by_kitId_and_submittedAt", ["kitId", "submittedAt"])
		/** What was decided on a kit, past any number its maker took back. */
		.index("by_kitId_and_decidedAt", ["kitId", "decidedAt"])
		.index("by_decidedAt", ["decidedAt"]),

	/**
	 * One document: Explore's section title and line, and the season's pick, each
	 * with who set it last. Written only by admin (`../admin/kitShelf.ts`).
	 */
	kit_shelf_config: defineTable({
		line: v.string(),
		/** Who last set the shelf's order, which the kits hold (`kits.shelfRank`). */
		orderChange: v.optional(changeValidator),
		seasonPick: v.array(v.id("kits")),
		/** Who last set the season's pick. */
		seasonPickChange: v.optional(changeValidator),
		/** Empty until the team writes one: no section, and no season on the shelf. */
		title: v.string(),
		/** Who last wrote the title and line. */
		updatedAt: v.number(),
		updatedBy: v.string(),
	}),

	/**
	 * A kit's numbers, in people who aren't its maker (`./stats.ts`): counts that
	 * only go up and lead back to nobody. Gone once the kit is taken down.
	 */
	kit_stats: defineTable({
		added: v.number(),
		/** Answered a check-in about any of its items. */
		answered: v.number(),
		/** Felt worse after any of its items. */
		heavier: v.number(),
		/** The same by item, for the team alone. */
		heavierItems: v.array(
			v.object({ itemKey: v.string(), people: v.number() })
		),
		helped: v.number(),
		kitId: v.id("kits"),
		notHelped: v.number(),
		/** Made their own kit from it. */
		remixed: v.number(),
		/** The last Monday it was rounded for its maker (`./statsSnapshot.ts`). */
		roundedAsOf: v.optional(v.number()),
	}).index("by_kitId", ["kitId"]),

	/**
	 * All a kit's maker sees of its numbers, once there's any to show, written on
	 * Mondays (`./statsSnapshot.ts`). Apart from `kit_stats`, so a maker's open app
	 * hears nothing when a count moves.
	 */
	kit_stats_snapshots: defineTable({
		...roundedNumbers,
		/** The Monday it's from, at midnight UTC. */
		asOf: v.number(),
		kitId: v.id("kits"),
	}).index("by_kitId", ["kitId"]),

	/**
	 * One takedown each (#1248), of a kit or, with `itemKey`, of one item of it:
	 * at most one of the whole kit. What was done and why stays on record
	 * (`./takedown.ts`).
	 */
	kit_takedowns: defineTable({
		/** The admin's Clerk id. */
		admin: v.string(),
		at: v.number(),
		/** When the last copy lost it; its tools may still be going (`kit_purges`). */
		copiesGoneAt: v.optional(v.number()),
		/** Where the next batch of copies starts, while some still have it. */
		cursor: v.optional(v.string()),
		itemKey: v.optional(v.string()),
		kitId: v.id("kits"),
		/** Whose it was; unset on a team or partner kit, and once their account is gone. */
		makerUserId: v.optional(v.id("emotional_profiles")),
		/** The team's words to the maker, gone with their data. */
		note: v.optional(v.string()),
		/**
		 * The takedown of a kit this one was remixed from, which took the item from
		 * this remix too (`reach`, `./takedown.ts`): never counted against its maker.
		 */
		ofTakedownId: v.optional(v.id("kit_takedowns")),
		/** When nothing of it was left in anyone's copy; unset until then. */
		purgedAt: v.optional(v.number()),
		reason: takedownReasonValidator,
		/**
		 * A remix lost an item on this pass. One made from that remix may have the
		 * item under its key and have been passed already, so they're gone through
		 * once more (`reach`).
		 */
		remixesAgain: v.optional(v.literal(true)),
		/** Where the next batch of remixes starts, while some are still to look at. */
		remixesCursor: v.optional(v.string()),
		/** When the last kit made from it was looked at; its copies go after. */
		remixesReachedAt: v.optional(v.number()),
	})
		.index("by_kitId_and_at", ["kitId", "at"])
		.index("by_copiesGoneAt_and_at", ["copiesGoneAt", "at"])
		.index("by_kitId_and_itemKey", ["kitId", "itemKey"])
		.index("by_makerUserId_and_at", ["makerUserId", "at"]),

	/**
	 * Snapshots of a kit, their words never changed but to erase a maker's. Items carry a stable `itemKey` so an
	 * installed copy's per-item edits merge across versions.
	 */
	kit_versions: defineTable({
		coverKey: v.string(),
		createdAt: v.number(),
		/**
		 * The kit was delisted while it said this, or later than this, and that
		 * wasn't taken back: the model never reads it (`keptFromAi`, #1247).
		 */
		delistedAt: v.optional(v.number()),
		forWhen: v.string(),
		items: v.array(kitItemValidator),
		kitId: v.id("kits"),
		language: v.string(),
		name: v.string(),
		needs: v.array(v.string()),
		number: v.number(),
		/** When Xolace approved these words (#1245): a copy of any other version stays marked as not checked (`linkOnlyTo`). */
		reviewedAt: v.optional(v.number()),
		/**
		 * When its maker sent it by link (`./share.ts`), or it was approved for the
		 * shelf (`../admin/kits.ts`). One never sent is theirs alone: a wipe and account deletion take it (`./erasure.ts`), or strip it if staff decided on it (`./reviewRecord.ts`).
		 */
		sentAt: v.optional(v.number()),
	}).index("by_kit_and_number", ["kitId", "number"]),

	/**
	 * What admin's Watch flags (#1255), one row a flag (`./watch.ts`). A crisis one
	 * names no person, session, check-in or escalation, by id or otherwise. Its
	 * index goes on through all it says, so no two of a week come in the order they
	 * were flagged in, which would say the day.
	 */
	kit_watch_flags: defineTable(watchFlagValidator)
		.index("by_kind_and_at_and_said", [
			"kind",
			"at",
			"kitId",
			"itemKey",
			"moment",
			"gap",
			"crisisFirst",
		])
		.index("by_kitId_and_kind_and_at", ["kitId", "kind", "at"]),

	/**
	 * A kit's identity and state. State is separate fields, not one enum: the
	 * label "Kits you made" shows (draft, link only, in review …) is derived.
	 */
	kits: defineTable({
		/** The pieces of theirs, by id, the maker agreed to send with the kit (#1240). */
		agreedPieces: v.optional(v.array(v.string())),
		/**
		 * Every kit a remix goes back to, nearest first, kept on it since a kit in
		 * between can be deleted; read only through `./ancestors.ts` (#1248).
		 */
		ancestorKitIds: v.optional(v.array(v.id("kits"))),
		/**
		 * The last review the server opened because content of the listed version
		 * was gone (`./goneContent.ts`), waiting or decided. It holds up nothing
		 * its maker does, and a newer version on the shelf ends it.
		 */
		contentReviewId: v.optional(v.id("kit_reviews")),
		coverKey: v.string(),
		createdAt: v.number(),
		credit: v.optional(creditValidator),
		/** Set while it's delisted (`./delist.ts`). */
		delistingId: v.optional(v.id("kit_delistings")),
		/**
		 * The items of it that were taken down (#1248), by key: no copy, and no
		 * version anyone new gets, has one again (`itemTakenDown`).
		 */
		itemsTakenDown: v.optional(v.array(v.string())),
		/** When a link to it was first made, kept once every link is closed. */
		linkedAt: v.optional(v.number()),
		/** When it went on the shelf: the order of "New on the shelf". */
		listedAt: v.optional(v.number()),
		liveVersionId: v.optional(v.id("kit_versions")),
		/**
		 * Which items stood for tools of the maker's own when they removed their
		 * copy, so adding it back copies none (`./ownTools.ts`). Never reaches a
		 * client; gone once they add it back, and with a wipe or their account.
		 */
		makerTools: v.optional(
			v.array(v.object({ itemKey: v.string(), toolId: v.id("memory_items") }))
		),
		makerType: makerTypeValidator,
		/**
		 * Empty for team and partner kits. Never reaches a client, but for the way
		 * to a vouched Xolacer's public profile (`./page.ts`, #1246).
		 */
		makerUserId: v.optional(v.id("emotional_profiles")),
		/**
		 * Curated need slugs (1–3): the source of truth every read uses. The team
		 * re-tags them here without a new version (#1237), or approves a team or
		 * partner kit's version that has others (#1246).
		 */
		needs: v.array(v.string()),
		/**
		 * Everything the listed version opens is gone, so it's off the shelf and
		 * its link opens nothing until something is back (`./goneContent.ts`).
		 */
		nothingLeft: v.optional(v.literal(true)),
		/** Their submission or appeal that's waiting (#1244): no edits until it's decided or taken back. */
		pendingReviewId: v.optional(v.id("kit_reviews")),
		/**
		 * What its maker last saved of a kit that's on the shelf (#1245) or was
		 * delisted (#1247), in review or not. Nobody else sees it: an approval makes it the live version.
		 */
		pendingVersionId: v.optional(v.id("kit_versions")),
		/** The kit it was remixed from; read only through `./remix.ts`. */
		remixOfKitId: v.optional(v.id("kits")),
		/**
		 * The version whose words passed the check before a link goes out
		 * (`./share.ts`), and how many parts of it still mention things only the
		 * maker knows; `flagged` is absent when that part couldn't be read.
		 */
		shareCheck: v.optional(
			v.object({
				flagged: v.optional(v.number()),
				versionId: v.id("kit_versions"),
			})
		),
		shelf: shelfStateValidator,
		/** The team's order on the shelf; lower first. */
		shelfRank: v.optional(v.number()),
		/** When it was first sent for review, kept once the review is over. */
		submittedAt: v.optional(v.number()),
		withdrawnAt: v.optional(v.number()),
	})
		.index("by_shelf_and_rank", ["shelf", "shelfRank"])
		.index("by_shelf_and_listedAt", ["shelf", "listedAt"])
		.index("by_maker", ["makerUserId"])
		.index("by_maker_and_shelf", ["makerUserId", "shelf"])
		/** The kits made from one, for its maker (`./howItsGoing.ts`). */
		.index("by_remixOfKitId_and_shelf", ["remixOfKitId", "shelf"]),
};
