import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import schema from "../schema";

const NOT_ERASED_YET = /not erased yet/i;

const ERASED: Record<string, string> = {
	activity_log: "jobs/accountDeletionSteps.ts",
	age_declarations: "jobs/accountDeletionFinalize.ts",
	channel_identities: "outreach/erasure.ts",
	channel_link_tokens: "outreach/erasure.ts",
	channel_moved_messages: "outreach/telegram/erase.ts",
	chat_blocks: "chat/core/erasure.ts",
	chat_edits: "chat/core/erasure.ts",
	chat_items: "chat/core/erasure.ts",
	chat_members: "chat/core/erasure.ts",
	chat_reaction_changes: "chat/core/reactionTotals.ts",
	chat_reactions: "chat/core/erasure.ts",
	chat_receipts: "chat/core/erasure.ts",
	chat_removed_text: "chat/core/erasure.ts",
	chat_states: "chat/core/erasure.ts",
	chat_typing: "chat/core/erasure.ts",
	compounding_stretches: "jobs/accountDeletionSteps.ts",
	consent_records: "jobs/accountDeletionSteps.ts",
	conversation_ratings: "jobs/accountDeletionFinalize.ts",
	credit_goodwill_grants: "credits/erasure.ts",
	credit_holds: "pieces/erasure.ts",
	credit_pack_grants: "credits/erasure.ts",
	credit_pack_refunds: "credits/erasure.ts",
	daily_quote_pushes: "dailyQuotes/schedule.ts",
	daily_quotes: "jobs/accountDeletionSteps.ts",
	email_channel_states: "outreach/email/state.ts",
	emotional_metadata: "lib/sessionCascade.ts",
	escalation_events: "jobs/accountDeletionSteps.ts",
	event_check_ins: "memory/items.ts",
	feedback: "jobs/accountDeletionSteps.ts",
	follow_up_cards: "followUps/erasure.ts",
	follow_up_responses: "lib/sessionCascade.ts",
	frozen_days: "jobs/accountDeletionSteps.ts",
	gift_offers: "gifts/erasure.ts",
	gift_signature_checks: "gifts/erasure.ts",
	gifts: "gifts/erasure.ts",
	insight_waitlist: "jobs/accountDeletionSteps.ts",
	intake_responses: "jobs/accountDeletionFinalize.ts",
	kept_questions: "keptQuestions/keep.ts",
	kit_delistings: "kits/standing.ts",
	kit_hides: "kits/hides.ts",
	kit_installs: "kits/erasure.ts",
	kit_maker_blocks: "kits/makerBlocks.ts",
	kit_maker_standing: "kits/standing.ts",
	kit_notices: "kits/notices.ts",
	kit_purges: "kits/purge.ts",
	kit_reports: "kits/reportCases.ts",
	kit_reviews: "kits/reviewErasure.ts",
	kit_takedowns: "kits/standing.ts",
	kits: "kits/erasure.ts",
	letter_blocks: "letters/erasure.ts",
	letter_profiles: "letters/erasure.ts",
	letter_reviews: "letters/erasure.ts",
	letter_strikes: "letters/erasure.ts",
	letters: "letters/erasure.ts",
	library_reads: "jobs/accountDeletionSteps.ts",
	listen_progress: "audio/progress.ts",
	memory_backfill_users: "memory/profileStore.ts",
	memory_cost_events: "memory/costLedger.ts",
	memory_cost_months: "memory/costLedger.ts",
	memory_do_not_record: "memory/items.ts",
	memory_forgets: "memory/items.ts",
	memory_item_extractions: "memory/items.ts",
	memory_item_queue: "memory/items.ts",
	memory_items: "memory/items.ts",
	memory_outcome_events: "memory/items.ts",
	memory_profile_queue: "memory/profileStore.ts",
	memory_profiles: "memory/profileStore.ts",
	moderation_reports: "chat/moderation/reports.ts",
	moderation_restrictions: "chat/moderation/restrictions.ts",
	moderation_sign_in_checks: "chat/moderation/returning.ts",
	monthly_event_states: "monthlyEvents/prompt.ts",
	notification_log: "jobs/accountDeletionSteps.ts",
	opening_question_views: "openingQuestions/pick.ts",
	outreach: "outreach/erasure.ts",
	paths: "lib/sessionCascade.ts",
	piece_removals: "pieces/erasure.ts",
	pieces: "pieces/erasure.ts",
	preferences: "jobs/accountDeletionFinalize.ts",
	product_feedback: "jobs/accountDeletionSteps.ts",
	push_devices: "lib/pushNotifications.ts",
	reflection_hides: "jobs/accountDeletionSteps.ts",
	reflection_reports: "jobs/accountDeletionSteps.ts",
	reflection_resonances: "jobs/accountDeletionSteps.ts",
	semantic_profiles: "jobs/accountDeletionFinalize.ts",
	sessions: "jobs/accountDeletionSteps.ts",
	signature_insights: "memory/profileStore.ts",
	spark_spends: "jobs/accountDeletionSteps.ts",
	steadiness_insights: "jobs/accountDeletionSteps.ts",
	talk_charges: "talk/erasure.ts",
	talk_demos: "jobs/accountDeletionSteps.ts",
	user_achievements: "jobs/accountDeletionSteps.ts",
	users: "jobs/accountDeletionFinalize.ts",
	xolacer_conversations: "xolacers/accountDeletion.ts",
	xolacer_profiles: "jobs/accountDeletionFinalize.ts",
};

const KEPT: Record<string, string> = {};

// Outside this walk: the credits component's ledger keys its rows by the
// profile id as a string, so no validator here names it. It is kept on
// purpose (no delete, no text): see `credits/erasure.ts`.

const OWNER_TABLES = new Set(["emotional_profiles", "users"]);

function holdsOwnerId(validator: unknown): boolean {
	const v = validator as {
		kind?: string;
		tableName?: string;
		fields?: Record<string, unknown>;
		members?: unknown[];
		element?: unknown;
		value?: unknown;
	} | null;
	switch (v?.kind) {
		case "id":
			return OWNER_TABLES.has(v.tableName ?? "");
		case "object":
			return Object.values(v.fields ?? {}).some(holdsOwnerId);
		case "union":
			return (v.members ?? []).some(holdsOwnerId);
		case "array":
			return holdsOwnerId(v.element);
		case "record":
			return holdsOwnerId(v.value);
		default:
			return false;
	}
}

function profileScopedTables(): string[] {
	return Object.entries(schema.tables)
		.filter(([, table]) =>
			holdsOwnerId((table as { validator: unknown }).validator)
		)
		.map(([name]) => name)
		.sort();
}

const CONVEX_DIR = path.resolve(process.cwd(), "convex");
const IMPORT = /from\s+"(\.{1,2}\/[^"]+)"/g;

function deletionFiles(): Set<string> {
	const seen = new Set<string>();
	const pending = [path.join(CONVEX_DIR, "jobs/accountDeletion.ts")];
	while (pending.length > 0) {
		const file = pending.pop() as string;
		if (seen.has(file) || file.includes("_generated")) {
			continue;
		}
		seen.add(file);
		for (const [, spec] of fs.readFileSync(file, "utf8").matchAll(IMPORT)) {
			const base = path.resolve(path.dirname(file), spec as string);
			const resolved = [`${base}.ts`, path.join(base, "index.ts")].find((f) =>
				fs.existsSync(f)
			);
			if (resolved) {
				pending.push(resolved);
			}
		}
	}
	return new Set([...seen].map((f) => path.relative(CONVEX_DIR, f)));
}

describe("account deletion's reach over profile-scoped tables (#1008)", () => {
	it("classifies every table that holds a profile or user id", () => {
		expect(profileScopedTables()).toEqual(
			[...Object.keys(ERASED), ...Object.keys(KEPT)].sort()
		);
	});

	it("finds a non-trivial set (guards against a broken schema walk)", () => {
		expect(profileScopedTables().length).toBeGreaterThanOrEqual(40);
		expect(profileScopedTables()).toContain("pieces");
	});

	it("keeps no table for want of erasing it", () => {
		for (const reason of Object.values(KEPT)) {
			expect(reason).not.toMatch(NOT_ERASED_YET);
		}
	});

	it("never both erases and keeps a table", () => {
		for (const table of Object.keys(ERASED)) {
			expect(Object.keys(KEPT)).not.toContain(table);
		}
	});

	it("erases each erased table in a file the deletion job reaches", () => {
		const reached = deletionFiles();
		const unreached = Object.entries(ERASED)
			.filter(
				([table, file]) =>
					!(
						reached.has(file) &&
						fs
							.readFileSync(path.join(CONVEX_DIR, file), "utf8")
							.includes(`"${table}"`)
					)
			)
			.map(([table]) => table);
		expect(unreached).toEqual([]);
	});
});
