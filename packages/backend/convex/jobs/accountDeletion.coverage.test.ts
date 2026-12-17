import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import schema from "../schema";

const NOT_ERASED_YET = /not erased yet/i;

/**
 * The guard that account deletion reaches every profile-scoped table
 * (#1008): every table with a field pointing at `emotional_profiles` or
 * `users` (at any depth: unions, arrays, nested objects) is either erased
 * by deletion or kept on purpose, with why. An erased table names the file
 * that erases it, which has to name the table and be imported, directly or
 * not, by `jobs/accountDeletion.ts`: dropping a drain from the job (and so
 * its import) fails here too.
 *
 * Failure modes: a new table holding a profile id is added and deletion
 * never learns of it (as `pieces` was, until #1008); a table is listed as
 * erased with no code that touches it; the schema walk silently finds
 * nothing.
 */

/**
 * Erased by deletion (rows deleted, or the owner link stripped), and the
 * file that does it, under `convex/`. That file must be reached from
 * `jobs/accountDeletion.ts` and name the table.
 */
const ERASED: Record<string, string> = {
	activity_log: "jobs/accountDeletionSteps.ts",
	age_declarations: "jobs/accountDeletionFinalize.ts",
	channel_identities: "outreach/erasure.ts",
	channel_link_tokens: "outreach/erasure.ts",
	channel_moved_messages: "outreach/telegram/erase.ts",
	compounding_stretches: "jobs/accountDeletionSteps.ts",
	consent_records: "jobs/accountDeletionSteps.ts",
	conversation_ratings: "jobs/accountDeletionFinalize.ts",
	// Deleted: staff's reason is about the person; the ledger keeps the
	// movement.
	credit_goodwill_grants: "credits/erasure.ts",
	// Released whole with the pieces they held for (#1008).
	credit_holds: "pieces/erasure.ts",
	// Owner stripped: kept so the store transaction is never granted again.
	credit_pack_grants: "credits/erasure.ts",
	// Owner stripped, as its grant's.
	credit_pack_refunds: "credits/erasure.ts",
	daily_quote_pushes: "dailyQuotes/schedule.ts",
	daily_quotes: "jobs/accountDeletionSteps.ts",
	email_channel_states: "outreach/email/state.ts",
	emotional_metadata: "lib/sessionCascade.ts",
	// Anonymized: kept for the safety audit.
	escalation_events: "jobs/accountDeletionSteps.ts",
	// Event check-ins waiting for their day (#1084): drained with the memory
	// items; those of a session's items go with it.
	event_check_ins: "memory/items.ts",
	// Anonymized, words stripped.
	feedback: "jobs/accountDeletionSteps.ts",
	follow_up_cards: "lib/sessionCascade.ts",
	follow_up_responses: "lib/sessionCascade.ts",
	frozen_days: "jobs/accountDeletionSteps.ts",
	// The gift offers they were shown, and passed (#1035), deleted.
	gift_offers: "gifts/erasure.ts",
	// Hashes of a giver's words that passed the check (#1026), deleted.
	gift_signature_checks: "gifts/erasure.ts",
	// Giver and claimer stripped: an unclaimed gift stays claimable, a
	// claimed one stays claimed, and the store transaction is recorded once
	// ever (#1024, #1025). The giver's name and note go with them (#1026);
	// the claimer's waiting or starting Plus months are forfeited (#1033).
	gifts: "gifts/erasure.ts",
	insight_waitlist: "jobs/accountDeletionSteps.ts",
	intake_responses: "jobs/accountDeletionFinalize.ts",
	letter_blocks: "letters/erasure.ts",
	letter_profiles: "letters/erasure.ts",
	letter_reviews: "letters/erasure.ts",
	letter_strikes: "letters/erasure.ts",
	letters: "letters/erasure.ts",
	library_reads: "jobs/accountDeletionSteps.ts",
	listen_progress: "audio/progress.ts",
	// Where a memory backfill had got to with them (#1086), with the profile.
	memory_backfill_users: "memory/profileStore.ts",
	// What their memory calls cost (#1076), deleted; everyone's totals
	// (memory_cost_totals) hold no profile id.
	memory_cost_events: "memory/costLedger.ts",
	memory_cost_months: "memory/costLedger.ts",
	// Memory items (#1078): drained with their queue, read marks and the
	// do-not-record list; those resting on a session also go with it.
	memory_do_not_record: "memory/items.ts",
	// Forgets in their undo window (#1080), drained with the items.
	memory_forgets: "memory/items.ts",
	memory_item_extractions: "memory/items.ts",
	memory_item_queue: "memory/items.ts",
	memory_items: "memory/items.ts",
	memory_outcome_events: "memory/items.ts",
	// The memory profile built from items, its build queue and its signature
	// insights (#1083).
	memory_profile_queue: "memory/profileStore.ts",
	memory_profiles: "memory/profileStore.ts",
	monthly_event_states: "monthlyEvents/prompt.ts",
	notification_log: "jobs/accountDeletionSteps.ts",
	outreach: "outreach/erasure.ts",
	paths: "lib/sessionCascade.ts",
	piece_removals: "pieces/erasure.ts",
	// With their audio in R2 (#1008).
	pieces: "pieces/erasure.ts",
	preferences: "jobs/accountDeletionFinalize.ts",
	// Anonymized; its text is kept (CONTEXT.md, "Feedback retention").
	product_feedback: "jobs/accountDeletionSteps.ts",
	push_devices: "lib/pushNotifications.ts",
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
	xolacer_conversations: "jobs/accountDeletionFinalize.ts",
	xolacer_profiles: "jobs/accountDeletionFinalize.ts",
};

/**
 * Kept after deletion, and why. A table belongs here only with a reason a
 * reviewer would accept; "not erased yet" names the gap so it can't be
 * mistaken for a decision.
 */
const KEPT: Record<string, string> = {};

// Outside this walk: the credits component's ledger keys its rows by the
// profile id as a string, so no validator here names it. It is kept on
// purpose (no delete, no text): see `credits/erasure.ts`.

const OWNER_TABLES = new Set(["emotional_profiles", "users"]);

/** Whether a validator, at any depth, holds an id of a profile or user. */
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

/** Every file under `convex/` that `jobs/accountDeletion.ts` imports, transitively. */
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
