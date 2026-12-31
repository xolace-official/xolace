import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { purgeEpisodicEntries } from "../episodicMemory";
import { purgeCard } from "../followUps/erasure";
import { purgeSessionItems } from "../memory/items";
import { purgeSessionSignatures } from "../memory/profileStore";
import { purgeSessionOutcomes } from "../memory/tools";
import { retireSessionLine } from "../reflections/lineSource";

export const SESSION_CASCADE_TABLES = [
	"session_turns",
	"emotional_metadata",
	"follow_up_cards",
	"follow_up_responses",
	"paths",
	"path_steps",
	"talk_turns",
	"talk_conversations",
	"memory_items",
	"memory_item_queue",
	"memory_item_extractions",
	"memory_outcome_events",
	"event_check_ins",
	"kept_questions",
] as const;

export const SESSION_ID_EXEMPT = {
	daily_quote_pushes:
		"The daily quote push's schedule (B19), no text: reaches a session only through the ids of its last send. A data wipe clears those; a dangling one is skipped when the send is settled.",
	escalation_events:
		"Safety-audit tombstone — retained (profileId stripped) even past account deletion; holds no user text by policy.",
	feedback:
		"Profile-scoped structural signal — anonymized in place on account deletion (owner link + text stripped), not cascaded with its session.",
	gift_offers:
		"A gift offer shown in the app (#1035), no text: `sessionId` only counts it against the one-offer-per-session budget it shares with the Plus offer. Drained per profile by account deletion and data wipe (gifts/erasure.ts); an id left dangling by retention matches no session and changes nothing.",
	kit_purges:
		"An uninstall or item removal still taking a support kit's tools (#1236), no text: its ids name kit tools, which no session made. Deleted when its purge finishes; account deletion and the data wipe run every one to the end (kits/erasure.ts).",
	memory_do_not_record:
		"What they asked Xolace never to keep again (#1080): it must outlive the session the words were said in, or they would be learned back. `sessionId` only says where a short quote's sentence is cut and may dangle, matching no session. Drained per profile by the data wipe and account deletion (memory/items.ts).",
	notification_log:
		"Push's compatibility record (ADR 0001); reaches a session only through its optional `outreachId`. Kept per profile like it was before the outreach layer.",
	outreach:
		"The per-profile record of what Xolace sent (#760); `followUpId` is provenance and reads as absent once the card is purged. Drained per profile by account deletion and data wipe (#760 slice 9, purge guard #735).",
	outreach_deliveries:
		"One row per channel attempt of an `outreach` row; follows that row's lifecycle, not its session's.",
	pieces:
		"A maker's own piece of music (#1010): it outlives the Kindling twig it was made for and that twig's session, as the maker keeps it until they delete it or their account (pieces/erasure.ts). `twigId` is provenance and may dangle; it holds no session text.",
	talk_charges:
		"An open talk-time reservation (#596), no text: it must still be released after its session is wiped. The talk-time sweeper removes it within ~2 h; account deletion releases it before the sessions go (talk/erasure.ts).",
} as const;

export async function purgeSessions(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	sessions: Doc<"sessions">[]
): Promise<void> {
	if (sessions.length === 0) {
		return;
	}

	await purgeEpisodicEntries(
		ctx,
		emotionalProfileId,
		sessions.map((s) => s._id)
	);
	await purgeSessionOutcomes(
		ctx,
		sessions.map((s) => s._id)
	);
	await purgeSessionItems(
		ctx,
		emotionalProfileId,
		sessions.map((s) => s._id)
	);
	await purgeSessionSignatures(
		ctx,
		emotionalProfileId,
		sessions.map((s) => s._id)
	);

	const conversationIds = new Set(
		sessions.flatMap((s) =>
			s.elevenLabsConversationId && !s.providerDeletedAt
				? [s.elevenLabsConversationId]
				: []
		)
	);
	for (const session of sessions) {
		const conversations = await ctx.db
			.query("talk_conversations")
			.withIndex("by_sessionId", (q) => q.eq("sessionId", session._id))
			.take(50);
		for (const c of conversations) {
			if (!c.providerDeletedAt) {
				conversationIds.add(c.conversationId);
			}
			await ctx.db.delete("talk_conversations", c._id);
		}
	}
	if (conversationIds.size) {
		await ctx.scheduler.runAfter(
			0,
			internal.talk.provider.deleteConversations,
			{
				conversationIds: [...conversationIds],
			}
		);
	}

	for (const session of sessions) {
		if (session.mirrorAudioStorageId) {
			await ctx.storage.delete(session.mirrorAudioStorageId);
		}

		const metadata = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", session._id))
			.unique();
		if (metadata) {
			await ctx.db.delete("emotional_metadata", metadata._id);
		}

		let turns: Doc<"session_turns">[];
		do {
			turns = await ctx.db
				.query("session_turns")
				.withIndex("by_session", (q) => q.eq("sessionId", session._id))
				.take(10);
			for (const turn of turns) {
				await ctx.db.delete("session_turns", turn._id);
			}
		} while (turns.length === 10);

		let lines: Doc<"talk_turns">[];
		do {
			lines = await ctx.db
				.query("talk_turns")
				.withIndex("by_session_and_seq", (q) => q.eq("sessionId", session._id))
				.take(100);
			for (const line of lines) {
				await ctx.db.delete("talk_turns", line._id);
			}
		} while (lines.length === 100);

		const cards = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_session", (q) => q.eq("sessionId", session._id))
			.take(10);
		for (const card of cards) {
			await purgeCard(ctx, card);
		}

		const paths = await ctx.db
			.query("paths")
			.withIndex("by_session", (q) => q.eq("sessionId", session._id))
			.take(10);
		for (const path of paths) {
			const steps = await ctx.db
				.query("path_steps")
				.withIndex("by_path", (q) => q.eq("pathId", path._id))
				.take(10);
			for (const step of steps) {
				await ctx.db.delete("path_steps", step._id);
			}
			await ctx.db.delete("paths", path._id);
		}

		const kept = await ctx.db
			.query("kept_questions")
			.withIndex("by_sessionId", (q) => q.eq("sessionId", session._id))
			.unique();
		if (kept) {
			await ctx.db.delete("kept_questions", kept._id);
		}

		await retireSessionLine(ctx, session);

		await ctx.db.delete("sessions", session._id);
	}
}
