// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	moderationResult,
	seedMetadata,
	seedSession,
} from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import { actionCacheMock, aggregatesMock, ragMock } from "./mocks.helpers";
import { must } from "./must.helpers";

const stub = vi.hoisted(() => ({
	distilled: undefined as unknown,
	moderation: undefined as unknown,
	rag: { entries: [] as { entryId: string; key?: string; text: string }[] },
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../rag", () => ragMock(stub.rag));
vi.mock("../ai/cached", () =>
	actionCacheMock(() => ({
		distilled: stub.distilled,
		moderation: stub.moderation,
	}))
);

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubEnv("REFLECTION_AUTHOR_KEY", "test-author-key");
	vi.spyOn(console, "error").mockImplementation(() => undefined);
	stub.moderation = moderationResult();
	stub.distilled = "a long walk helped more than I expected";
	stub.rag.entries = [];
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

async function shareSession(
	user: SeededUser,
	text: string,
	metadata: Parameters<typeof seedMetadata>[3] = {}
) {
	const sessionId = await seedSession(user.root, user.profileId, {
		distilledText: text,
		kept: true,
		mirrorText: `mirror of: ${text}`,
		state: "completed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, metadata);
	await user.t.mutation(api.sessions.recordPostSessionFeedback, {
		contributedReflection: true,
		sessionId,
	});
	await user.root.action(internal.jobs.reflectionAnonymizer.anonymize, {
		sessionId,
	});
	return sessionId;
}

async function matchingSession(
	user: SeededUser,
	overrides: Parameters<typeof seedSession>[2] = {}
) {
	const sessionId = await seedSession(user.root, user.profileId, {
		mirrorText: "Carrying it again.",
		state: "completed",
		...overrides,
	});
	await seedMetadata(user.root, sessionId, user.profileId);
	return sessionId;
}

const shownTo = async (user: SeededUser, sessionId: Id<"sessions">) =>
	(await user.t.query(api.reflections.matchForSession, { sessionId })).map(
		(r) => r.displayText
	);

describe("matchForSession (free tag cascade)", () => {
	it("never shows a contributor their own session reflection; others still see it", async () => {
		const a = await asNewUser(1);
		const b = await asNewUser(2, a.root);
		await shareSession(a, "I kept waiting for the other shoe to drop");

		expect(await shownTo(a, await matchingSession(a))).toEqual([]);
		expect(await shownTo(b, await matchingSession(b))).toEqual([
			"I kept waiting for the other shoe to drop",
		]);
	});
});

describe("listRecent", () => {
	it("leaves out the viewer's newest own reflection; others still see it", async () => {
		const a = await asNewUser(1);
		const b = await asNewUser(2, a.root);
		await shareSession(b, "theirs");
		await shareSession(a, "mine, just shared");

		const recent = async (user: SeededUser) =>
			(await user.t.query(api.reflections.listRecent, { limit: 1 })).map(
				(r) => r.displayText
			);
		expect(await recent(a)).toEqual(["theirs"]);
		expect(await recent(b)).toEqual(["mine, just shared"]);
	});
});

describe("what the peers path returns", () => {
	it("never carries the author tag", async () => {
		const a = await asNewUser(1);
		const b = await asNewUser(2, a.root);
		await shareSession(a, "mine");

		const sessionId = await matchingSession(b);
		const matched = await b.t.query(api.reflections.matchForSession, {
			sessionId,
		});
		const recent = await b.t.query(api.reflections.listRecent, { limit: 4 });
		expect(matched).toHaveLength(1);
		expect(recent).toHaveLength(1);
		for (const r of [...matched, ...recent]) {
			expect(r).not.toHaveProperty("authorTag");
		}
	});
});

describe("migrations:tagReflectionAuthors", () => {
	async function sharedBeforeTheFix(
		user: SeededUser,
		session: { distilledText?: string; mirrorText?: string }
	) {
		const sessionId = await matchingSession(user, {
			contributedReflection: true,
			kept: true,
			...session,
		});
		const text = session.distilledText ?? session.mirrorText ?? "";
		await user.root.run((ctx) =>
			ctx.db.insert("reflections", {
				addedAt: Date.now(),
				displayText: text,
				intensity: 8,
				isSeed: false,
				primaryEmotion: "anxiety",
				resonanceCount: 0,
				status: "active",
				thematicTags: ["work"],
			})
		);
		return sessionId;
	}

	const runBackfill = async (root: SeededUser["root"]) => {
		for (const pass of [
			internal.migrations.claimReflectionAuthors,
			internal.migrations.tagReflectionAuthors,
		]) {
			await root.mutation(pass, {
				batchSize: 100,
				cursor: null,
				dryRun: false,
				oneBatchOnly: true,
			});
		}
	};

	it("tags session reflections pooled before the fix, from distilled or mirror text", async () => {
		const a = await asNewUser(1);
		const b = await asNewUser(2, a.root);
		await sharedBeforeTheFix(a, { distilledText: "distilled, mine" });
		await sharedBeforeTheFix(a, { mirrorText: "mirror, mine" });
		const sessionId = await matchingSession(a);
		expect(await shownTo(a, sessionId)).toHaveLength(2);

		await runBackfill(a.root);

		expect(await shownTo(a, sessionId)).toEqual([]);
		expect((await shownTo(b, await matchingSession(b))).sort()).toEqual([
			"distilled, mine",
			"mirror, mine",
		]);
	});

	it("tags every pooled copy past the first batch, on the first run and on a re-run", async () => {
		const a = await asNewUser(1);
		const text = "pooled many times by a re-run job";
		await sharedBeforeTheFix(a, { distilledText: text });
		const copies = async () =>
			await a.root.run((ctx) =>
				ctx.db
					.query("reflections")
					.withIndex("by_seed_displayText", (q) =>
						q.eq("isSeed", false).eq("displayText", text)
					)
					.collect()
			);
		const [first] = await copies();
		const { _id, _creationTime, ...row } = must(first, "a pooled copy");
		const extra = 15;
		for (let i = 0; i < extra; i++) {
			await a.root.run((ctx) => ctx.db.insert("reflections", row));
		}

		await runBackfill(a.root);
		const tagged = await copies();
		expect(tagged).toHaveLength(extra + 1);
		const tags = new Set(tagged.map((r) => r.authorTag));
		expect(tags.size).toBe(1);
		expect([...tags][0]).toEqual(expect.any(String));

		await a.root.run((ctx) => ctx.db.insert("reflections", row));
		await runBackfill(a.root);
		expect((await copies()).filter((r) => r.authorTag === undefined)).toEqual(
			[]
		);
	});

	it("leaves text two profiles both wrote untagged, and still tags the rest", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		const a = await asNewUser(1);
		const b = await asNewUser(2, a.root);
		const shared = "I just needed someone to listen";
		await sharedBeforeTheFix(a, { distilledText: shared });
		await sharedBeforeTheFix(b, { distilledText: shared });
		await sharedBeforeTheFix(a, { distilledText: "only mine" });

		await runBackfill(a.root);

		const rows = await a.root.run((ctx) =>
			ctx.db
				.query("reflections")
				.withIndex("by_seed_displayText", (q) => q.eq("isSeed", false))
				.collect()
		);
		const tagsOf = (text: string) =>
			rows.filter((r) => r.displayText === text).map((r) => r.authorTag);
		expect(tagsOf(shared)).toEqual([undefined, undefined]);
		expect(tagsOf("only mine")).toEqual([expect.any(String)]);
		expect(console.warn).toHaveBeenCalledWith(
			expect.stringContaining("left untagged for manual review")
		);
		expect(await shownTo(b, await matchingSession(b))).toEqual([
			shared,
			shared,
			"only mine",
		]);
	});
});
