import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The memory gate is the only way to personal memory (#1075): no reader
 * searches episodes or reads the memory profile itself, so personal memory
 * off and the crisis rules hold for every reader, a new one included. This
 * scans the backend's source for the ways in.
 */
const WAYS_IN: Record<string, RegExp> = {
	"a memory item read": /\.(get|query)\(\s*["']memory_items["']/,
	"a memory profile line read":
		/\.(get|query)\(\s*["'](memory_profiles|signature_insights)["']/,
	"a memory profile read": /\.(get|query)\(\s*["']semantic_profiles["']/,
	"a memory profile render": /\b(renderSemanticProfile|renderMemoryProfile)\(/,
	"a RAG search": /\brag\.search\(/,
	"an episode search": /\bsearchEpisodes\(/,
};

/** Files allowed through, and why. Everything else reads via memory/gate.ts. */
const ALLOWED: Record<string, string> = {
	"ai/helpers/namespaceIndex.ts": "searches meaning namespaces (catalogue)",
	"jobs/accountDeletionFinalize.ts": "deletes the memory profile",
	"jobs/dataRetention.ts": "deletes memory profile versions past retention",
	"jobs/dataWipe.ts": "deletes the memory profile",
	"memory/checkIns.ts":
		"plans the next event check-in from an item's day; sends only what the gate lets through (#1084)",
	"memory/episodes.ts": "the gate's episode search",
	"memory/forget.ts": "hides and purges forgotten items (#1080)",
	"memory/gate.ts": "the gate",
	"memory/items.ts": "memory items' writer and purges (#1078)",
	"memory/profile.ts": "the memory profile's builder (#1083)",
	"memory/profileRender.ts": "renders what the gate let through (#1083)",
	"memory/profileStore.ts": "the memory profile's store and purges (#1083)",
	"memory/purge.ts": "purges what memory kept",
	"memory/tools.ts": "purges outcome events with their session (#1079)",
	"reflectionsRag.ts": "searches the shared reflection pool, not a person",
	"semanticProfiles.ts": "the memory profile's writer",
};

const ROOT = path.resolve(process.cwd(), "convex");

function sources(dir = ROOT): string[] {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			return entry.name === "_generated" || entry.name === "test"
				? []
				: sources(full);
		}
		return entry.name.endsWith(".ts") &&
			!entry.name.endsWith(".test.ts") &&
			!entry.name.endsWith(".eval.ts")
			? [path.relative(ROOT, full)]
			: [];
	});
}

describe("memory gate boundary", () => {
	const files = sources();

	it("finds the backend's sources (guards against a broken walk)", () => {
		expect(files.length).toBeGreaterThan(100);
		expect(files).toContain("memory/gate.ts");
	});

	it("no reader reaches personal memory except through the gate", () => {
		const leaks = files.flatMap((file) => {
			if (file in ALLOWED) {
				return [];
			}
			const src = fs.readFileSync(path.join(ROOT, file), "utf8");
			return Object.entries(WAYS_IN)
				.filter(([, pattern]) => pattern.test(src))
				.map(([way]) => `${file}: ${way}`);
		});
		expect(leaks).toEqual([]);
	});

	it("every allowed file still needs its exception", () => {
		const stale = Object.keys(ALLOWED).filter((file) => {
			const src = fs.readFileSync(path.join(ROOT, file), "utf8");
			return !Object.values(WAYS_IN).some((pattern) => pattern.test(src));
		});
		expect(stale).toEqual([]);
	});
});
