import { Migrations } from "@convex-dev/migrations";
import { components, internal } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { backfillProfile } from "./achievements/backfill";
import { measurePeaksLater } from "./audio/trackPeaks";
import { reflectionRank } from "./lib/aggregates";
import { authorTagFor } from "./lib/reflectionAuthor";
import { FREEZE_CAP } from "./lib/streakFreezes";
import { searchTextOf, trackSearchTextOf } from "./library/searchText";
import { kitToolLaneOf } from "./memory/items";
import { queueKitToolLane } from "./memory/tools";
import { insertOldSettingsFeedback } from "./productFeedback";
import { addQuoteThemes } from "./quotes";
import { localDayKey, shiftDayKey } from "./streaks/activityLog";

export const migrations = new Migrations<DataModel>(components.migrations);

export const run = migrations.runner();

export const renameRawInput = migrations.define({
	migrateOne: () => undefined,
	table: "sessions",
});

export const renameUserInput = migrations.define({
	migrateOne: () => undefined,
	table: "session_turns",
});

export const backfillLongestStreak = migrations.define({
	migrateOne: (_ctx, doc) => {
		if (doc.longestStreak === undefined) {
			return { longestStreak: doc.currentStreak };
		}
	},
	table: "emotional_profiles",
});

export const backfillReflectionRank = migrations.define({
	migrateOne: async (ctx, doc) => {
		await reflectionRank.insertIfDoesNotExist(ctx, doc);
	},
	table: "emotional_profiles",
});
export const cutoverActivityLog = migrations.define({
	migrateOne: async (ctx, doc) => {
		const expired =
			!doc.lastSessionAt ||
			Date.now() - doc.lastSessionAt > 48 * 60 * 60 * 1000;

		if (expired || doc.currentStreak === 0) {
			if (doc.currentStreak !== 0) {
				return {
					currentStreak: 0,
					longestStreak: doc.longestStreak ?? doc.currentStreak,
				};
			}
			return;
		}

		if (!doc.lastSessionAt) {
			return;
		}

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", doc._id))
			.unique();
		const timezone = preferences?.notifications.timezone ?? "UTC";
		const dayKey = localDayKey(doc.lastSessionAt, timezone);

		const existing = await ctx.db
			.query("activity_log")
			.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
				q
					.eq("emotionalProfileId", doc._id)
					.eq("dayKey", dayKey)
					.eq("actionType", "reflect")
			)
			.unique();
		if (existing) {
			return;
		}

		await ctx.db.insert("activity_log", {
			actionType: "reflect",
			count: 1,
			createdAt: doc.lastSessionAt,
			dayKey,
			emotionalProfileId: doc._id,
			updatedAt: doc.lastSessionAt,
		});
	},
	table: "emotional_profiles",
});

const RESTORE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
export const restoreBestStreak = migrations.define({
	migrateOne: async (ctx, doc) => {
		const best = Math.max(doc.longestStreak ?? 0, doc.currentStreak);
		const recent =
			doc.lastSessionAt !== undefined &&
			Date.now() - doc.lastSessionAt < RESTORE_WINDOW_MS;
		if (best === 0 || !recent || doc.streakRevivedDay !== undefined) {
			return;
		}

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", doc._id))
			.unique();
		const today = localDayKey(
			Date.now(),
			preferences?.notifications.timezone ?? "UTC"
		);
		return {
			brokenStreak: undefined,
			currentStreak: best,
			longestStreak: best,
			streakFreezes: Math.max(doc.streakFreezes ?? 0, FREEZE_CAP),
			streakRevivedDay: shiftDayKey(today, -1),
		};
	},
	table: "emotional_profiles",
});

export const backfillLibrarySearchText = migrations.define({
	migrateOne: async (ctx, doc) => {
		const facets = await ctx.db
			.query("library_entry_facets")
			.withIndex("by_entryId", (q) => q.eq("entryId", doc._id))
			.take(500);
		const searchText = searchTextOf(doc, facets);
		if (doc.searchText !== searchText) {
			return { searchText };
		}
	},
	table: "library_entries",
});

export const backfillTrackSearchText = migrations.define({
	migrateOne: (_ctx, doc) => {
		const searchText = trackSearchTextOf(doc);
		if (doc.searchText !== searchText) {
			return { searchText };
		}
	},
	table: "audio_tracks",
});

export const backfillLibrarySavedAt = migrations.define({
	migrateOne: (_ctx, doc) => {
		if (doc.saved && doc.savedAt === undefined) {
			return { savedAt: doc._creationTime };
		}
	},
	table: "library_reads",
});

export const claimReflectionAuthors = migrations.define({
	migrateOne: async (ctx, session) => {
		const text = session.distilledText ?? session.mirrorText;
		if (!text) {
			return;
		}
		const pooled = await ctx.db
			.query("reflections")
			.withIndex("by_seed_displayText", (q) =>
				q.eq("isSeed", false).eq("displayText", text)
			)
			.first();
		if (!pooled) {
			return;
		}
		const authorTag = await authorTagFor(session.emotionalProfileId);
		if (!authorTag) {
			throw new Error("Set REFLECTION_AUTHOR_KEY before tagging reflections");
		}
		const claimed = await ctx.db
			.query("reflection_author_claims")
			.withIndex("by_displayText_and_authorTag", (q) =>
				q.eq("displayText", text).eq("authorTag", authorTag)
			)
			.unique();
		if (!claimed) {
			await ctx.db.insert("reflection_author_claims", {
				authorTag,
				displayText: text,
			});
		}
	},
	table: "sessions",
});

export const tagReflectionAuthors = migrations.define({
	migrateOne: async (ctx, reflection) => {
		if (reflection.isSeed || reflection.authorTag !== undefined) {
			return;
		}
		const claims = await ctx.db
			.query("reflection_author_claims")
			.withIndex("by_displayText_and_authorTag", (q) =>
				q.eq("displayText", reflection.displayText)
			)
			.take(2);
		if (claims.length > 1) {
			console.warn(
				`tagReflectionAuthors: reflection ${reflection._id} has text from more than one profile; left untagged for manual review`
			);
			return;
		}
		const [claim] = claims;
		if (claim) {
			return { authorTag: claim.authorTag };
		}
	},
	table: "reflections",
});

export const tagReflectionAuthorsAll = migrations.runner([
	internal.migrations.claimReflectionAuthors,
	internal.migrations.tagReflectionAuthors,
]);

export const BACKFILL_SPREAD_MS = 5 * 60 * 1000;
const spread = () => Math.random() * BACKFILL_SPREAD_MS;

export const backfillLibraryIndex = migrations.define({
	migrateOne: async (ctx, doc) => {
		if (doc.active) {
			await ctx.scheduler.runAfter(
				spread(),
				internal.ai.library.embed.indexEntry,
				{ entryId: doc._id }
			);
		}
	},
	table: "library_entries",
});

export const backfillTrackIndex = migrations.define({
	migrateOne: async (ctx, doc) => {
		if (doc.active) {
			await ctx.scheduler.runAfter(
				spread(),
				internal.ai.paths.trackSearch.indexTrack,
				{ trackId: doc._id }
			);
		}
	},
	table: "audio_tracks",
});

export const backfillTrackPeaks = migrations.define({
	migrateOne: async (ctx, doc) => {
		if (doc.peaks === undefined) {
			await measurePeaksLater(ctx, doc, spread());
		}
	},
	table: "audio_tracks",
});

export const backfillAchievements = migrations.define({
	batchSize: 1,
	migrateOne: async (ctx, doc) => {
		await backfillProfile(ctx, doc);
	},
	table: "emotional_profiles",
});

export const backfillQuoteThemes = migrations.define({
	migrateOne: async (ctx, doc) => {
		await addQuoteThemes(ctx, doc);
	},
	table: "quotes",
});

export const moveGeneralFeedback = migrations.define({
	migrateOne: async (ctx, doc) => {
		if (doc.type !== "general") {
			return;
		}
		await insertOldSettingsFeedback(ctx, {
			createdAt: doc.createdAt,
			emotionalProfileId: doc.emotionalProfileId,
			text: doc.text ?? "",
		});
		await ctx.db.delete("feedback", doc._id);
	},
	table: "feedback",
});

/**
 * Tool-lane entries for kit tools added before `addKitTool` embedded them
 * (#1250), so fitting and Talk's tool block find them. Run by hand once after
 * deploy, never by an agent against staging or prod:
 * `npx convex run migrations:run '{"fn": "migrations:backfillKitToolLane"}'`.
 * Safe to rerun: an entry is replaced by its key, never added twice, and a
 * tool purged meanwhile drops its entry once embedded (`embedKitTools`).
 * Memory off doesn't skip anyone: kit entries are kept whatever the setting.
 */
export const backfillKitToolLane = migrations.define({
	migrateOne: async (ctx, install) => {
		await queueKitToolLane(
			ctx,
			install.emotionalProfileId,
			await kitToolLaneOf(ctx, install)
		);
	},
	table: "kit_installs",
});

export const runAll = migrations.runner([
	internal.migrations.renameRawInput,
	internal.migrations.renameUserInput,
	internal.migrations.backfillLongestStreak,
	internal.migrations.backfillReflectionRank,
	internal.migrations.backfillLibrarySearchText,
	internal.migrations.backfillTrackSearchText,
	internal.migrations.backfillLibrarySavedAt,
	internal.migrations.backfillLibraryIndex,
	internal.migrations.backfillTrackIndex,
	internal.migrations.backfillQuoteThemes,
]);
