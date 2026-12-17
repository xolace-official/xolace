import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EPISODIC_PURGE_HELPERS } from "../episodicMemory";
import schema from "../schema";
import { SESSION_CASCADE_TABLES, SESSION_ID_EXEMPT } from "./sessionCascade";

const DRAIN_MEMORY_COST_CALL = /\bdrainMemoryCost[(,]/;
const DRAIN_MEMORY_ITEMS_CALL = /\bdrainMemoryItems[(,]/;
const PURGE_SESSION_ITEMS_CALL = /\bpurgeSessionItems\(/;
const COMPOUNDING = /compounding/i;
const SAFEGUARD_REFERENCE =
	/\.riskFlag|\.safeguardLevel|evaluateSafeguard|escalation_events/;

/**
 * The guard that makes lib/sessionCascade the single owner of the session
 * reference graph: every table carrying a `sessionId` must be either purged
 * by purgeSessions or explicitly exempted with a reason.
 *
 * This is the test that would have caught `follow_up_cards` — added to the
 * schema, wired into dataWipe and accountDeletion, silently forgotten by
 * dataRetention, leaving orphan cards pointing at deleted sessions.
 */
function tablesWithSessionId(): string[] {
	const found = new Set<string>();
	// Direct: a `sessionId` field. Transitive: a `v.id()` field pointing at a
	// table already in the set (`path_steps.pathId` → `paths.sessionId`).
	// Iterate to a fixpoint so a chain of any depth is caught.
	let grew = true;
	while (grew) {
		grew = false;
		for (const [name, table] of Object.entries(schema.tables)) {
			if (found.has(name)) {
				continue;
			}
			// validator.fields is the object validator's field map for a defineTable.
			const fields: Record<string, any> =
				(table as any).validator?.fields ?? {};
			const references =
				"sessionId" in fields ||
				Object.values(fields).some(
					(f) => f?.kind === "id" && found.has(f.tableName)
				);
			if (references) {
				found.add(name);
				grew = true;
			}
		}
	}
	return [...found].sort();
}

describe("session cascade reference graph", () => {
	it("classifies every table that references a session", () => {
		const classified = [
			...SESSION_CASCADE_TABLES,
			...Object.keys(SESSION_ID_EXEMPT),
		].sort();

		expect(tablesWithSessionId()).toEqual(classified);
	});

	it("finds a non-trivial set (guards against a broken schema walk)", () => {
		// If introspection silently returns [], the assertion above would pass
		// only when both lists are empty — which they never are.
		expect(tablesWithSessionId().length).toBeGreaterThanOrEqual(5);
	});

	it("never both purges and exempts the same table", () => {
		for (const table of SESSION_CASCADE_TABLES) {
			expect(Object.keys(SESSION_ID_EXEMPT)).not.toContain(table);
		}
	});
});

/**
 * The same invariant one level down, for the vector store: an episodic key
 * class whose purge helper is never called leaves embeddings alive after the
 * rows that produced them are gone. Two classes exist now (sessions, and
 * quote replies — ADR 0007), and neither wipe loop touches a vector on its
 * own, so "there is a helper" is not the same fact as "something calls it".
 */
function deletionSources(): string[] {
	const roots = [
		path.resolve(process.cwd(), "convex/jobs"),
		path.resolve(process.cwd(), "convex/lib"),
	];
	const files: string[] = [];
	for (const root of roots) {
		for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
			if (!(entry.isFile() && entry.name.endsWith(".ts"))) {
				continue;
			}
			if (entry.name.endsWith(".test.ts")) {
				continue;
			}
			files.push(path.join(root, entry.name));
		}
	}
	return files;
}

describe("episodic key classes", () => {
	const sources = deletionSources().map((f) => fs.readFileSync(f, "utf8"));

	it("finds the deletion sources (guards against a broken file walk)", () => {
		expect(sources.length).toBeGreaterThanOrEqual(5);
	});

	// Profile-keyed, not session-keyed, so the schema walk above can't see it
	// (ADR 0020): wipe and account deletion drop every row, retention the
	// closed ones past cutoff. Behaviour is in compounding/stretches.test.ts.
	it.each(["dataWipe.ts", "dataRetention.ts", "accountDeletionSteps.ts"])(
		"%s deletes compounding stretches",
		(file) => {
			const src = fs.readFileSync(
				path.resolve(process.cwd(), "convex/jobs", file),
				"utf8"
			);
			expect(src).toContain(`ctx.db.delete("compounding_stretches"`);
		}
	);

	// Built from sessions but keyed by profile, so the schema walk can't see
	// them either (#1075): nothing derived outlives its sources. Each deletion
	// job drops both; account deletion splits its steps across two files.
	// Behaviour: jobs' own tests and privacy/retention.test.ts.
	const job = (...files: string[]) =>
		files
			.map((f) =>
				fs.readFileSync(path.resolve(process.cwd(), "convex/jobs", f), "utf8")
			)
			.join("\n");
	it.each([
		["data wipe", ["dataWipe.ts"]],
		["data retention", ["dataRetention.ts"]],
		[
			"account deletion",
			["accountDeletionSteps.ts", "accountDeletionFinalize.ts"],
		],
	])("%s deletes memory profiles and steadiness insights", (_job, files) => {
		const src = job(...files);
		expect(src).toContain(`ctx.db.delete("semantic_profiles"`);
		expect(src).toContain(`ctx.db.delete("steadiness_insights"`);
	});

	// The memory cost ledger (#1076) is keyed by profile and holds no words,
	// so data retention leaves it (it has its own 90-day log sweep); a wipe
	// and account deletion drop it. Behaviour: memory/costLedger.test.ts.
	it.each([
		["data wipe", "dataWipe.ts"],
		["account deletion", "accountDeletion.ts"],
	])("%s drains the memory cost ledger", (_job, file) => {
		// Called (or listed as a step), not just imported.
		expect(job(file)).toMatch(DRAIN_MEMORY_COST_CALL);
	});

	// Memory items (#1078): those resting on a session die with it in
	// purgeSessions (the schema walk above); a wipe and account deletion drain
	// the rest, with the do-not-record list; memory off drops the items.
	// Behaviour: memory/itemPurges.test.ts.
	it.each([
		["data wipe", "dataWipe.ts"],
		["account deletion", "accountDeletion.ts"],
	])("%s drains memory items", (_job, file) => {
		expect(job(file)).toMatch(DRAIN_MEMORY_ITEMS_CALL);
	});

	it("purgeSessions purges the memory items resting on them", () => {
		const src = fs.readFileSync(
			path.resolve(process.cwd(), "convex/lib/sessionCascade.ts"),
			"utf8"
		);
		expect(src).toMatch(PURGE_SESSION_ITEMS_CALL);
	});

	it("turning personal memory off drops memory items", () => {
		const src = fs.readFileSync(
			path.resolve(process.cwd(), "convex/memory/purge.ts"),
			"utf8"
		);
		expect(src).toContain("internal.memory.items.dropItemsForMemoryOff");
	});

	it("turning personal memory off deletes the memory profile", () => {
		const src = fs.readFileSync(
			path.resolve(process.cwd(), "convex/memory/purge.ts"),
			"utf8"
		);
		expect(src).toContain(`ctx.db.delete("semantic_profiles"`);
	});

	it.each(Object.entries(EPISODIC_PURGE_HELPERS))(
		"purges the %s key class from a deletion job",
		(_keyClass, helper) => {
			const callers = sources.filter((src) => src.includes(`${helper}(`));
			expect(callers.length).toBeGreaterThan(0);
		}
	);
});

/**
 * Compounding and safeguard are separate axes with no cross-feed (#489):
 * safeguard watches the present moment, compounding one domain over weeks,
 * and neither reads the other. Crisis sessions still count as readings
 * (compounding/stretches.test.ts).
 */
describe("compounding ⟂ safeguard", () => {
	const src = (file: string) =>
		fs.readFileSync(path.resolve(process.cwd(), "convex", file), "utf8");

	it("safeguard never reads compounding", () => {
		expect(src("ai/safeguard.ts")).not.toMatch(COMPOUNDING);
	});

	it.each([
		"compounding/detect.ts",
		"compounding/stretches.ts",
		"compounding/readings.ts",
	])("%s never reads or writes safeguard state", (file) => {
		expect(src(file)).not.toMatch(SAFEGUARD_REFERENCE);
	});
});
