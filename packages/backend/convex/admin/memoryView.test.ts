// @vitest-environment edge-runtime
/**
 * #1085: the admin's read-only look at one user's memory: their memory
 * items and version chains, the memory profile with each line's evidence,
 * signature insights, and the sessions behind them. What can go wrong: a
 * non-admin gets in; a view leaves no audit row or changes their memory; a
 * forgotten item (inside its undo window), a crisis session's item or
 * anything with personal memory off shows; the gate's admin exception
 * reaches another reader.
 */
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	asUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	type FakeRagEntry,
	posthogMock,
	ragFake,
	revenuecatMock,
} from "../test/mocks.helpers";

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
vi.mock("../rag", () => ragFake(store));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
/** Whether they have Xolace Plus. */
const plus = vi.hoisted(() => ({ on: false }));
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));

/** The forget workflow never runs here: forgotten items wait in their window. */
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = async () => "wf_test" as never;
		cancel = async () => undefined;
	}
	return { ...real, WorkflowManager };
});

const ADMIN = 9;
const clerkIdOf = (n: number) => makeIdentity(n).subject;

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(Date.UTC(2026, 11, 12, 12));
	store.clear();
	plus.on = false;
	user = await asNewUser();
	// A forget queues its scan for mentions on the memory pool (#1080).
	workpoolTest.register(user.root, "memoryWork");
});

afterEach(() => {
	vi.useRealTimers();
});

const view = (clerkUserId = clerkIdOf(1)) =>
	asAdmin(ADMIN, user.root).mutation(api.admin.memoryView.viewUserMemory, {
		clerkUserId,
	});

/** A finished session of theirs. */
const session = (overrides: Partial<Doc<"sessions">> = {}) =>
	seedSession(user.root, user.profileId, { state: "completed", ...overrides });

/** A memory item of theirs, kept from `sessionId` unless the source says not. */
async function item(
	text: string,
	overrides: Partial<Doc<"memory_items">> = {}
): Promise<Id<"memory_items">> {
	const sessionId =
		overrides.source && overrides.source.kind !== "session"
			? undefined
			: (overrides.sessionId ?? (await session()));
	const now = Date.now();
	return await user.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: now,
			emotionalProfileId: user.profileId,
			importance: 0.6,
			lastSeenAt: now,
			latest: true,
			origin: "stated",
			quote: text,
			sightings: 1,
			source: { kind: "session" },
			status: "suggested",
			text,
			type: "fact",
			version: 1,
			...overrides,
			...(sessionId ? { sessionId } : {}),
		})
	);
}

/** A memory profile row with these lines. */
const profileWith = (lines: Doc<"memory_profiles">["lines"]) =>
	user.root.run((ctx) =>
		ctx.db.insert("memory_profiles", {
			calibration: "Short replies land best.",
			emotionalProfileId: user.profileId,
			lines,
			updatedAt: Date.now(),
			version: 3,
			writerVersion: "profile-v1-test",
		})
	);

const line = (text: string, itemIds: Id<"memory_items">[]) => ({
	at: Date.now(),
	itemIds,
	section: "people" as const,
	text,
});

/** Every item id the view shows, across its version chains. */
const shownIds = (result: Awaited<ReturnType<typeof view>>) =>
	result?.chains.flatMap((c) => c.versions.map((v) => v.id)) ?? [];

const setMemory = (enabled: boolean) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				personalMemoryEnabled: enabled,
			});
		}
	});

describe("viewUserMemory: who may look", () => {
	it("rejects anyone without the admin role, and writes nothing", async () => {
		await expect(
			asUser(2, user.root).mutation(api.admin.memoryView.viewUserMemory, {
				clerkUserId: clerkIdOf(1),
			})
		).rejects.toThrow(/forbidden|Admin role required/);
		await expect(
			user.t.mutation(api.admin.memoryView.viewUserMemory, {
				clerkUserId: clerkIdOf(1),
			})
		).rejects.toThrow(/forbidden|Admin role required/);

		const rows = await user.root.run((ctx) =>
			ctx.db.query("admin_audit_log").take(5)
		);
		expect(rows).toEqual([]);
	});

	it("writes one audit row per look, a user who doesn't exist included", async () => {
		await view();
		expect(await view(clerkIdOf(5))).toBeNull();

		const rows = await user.root.run((ctx) =>
			ctx.db.query("admin_audit_log").take(5)
		);
		expect(rows).toHaveLength(2);
		expect(rows[0]).toMatchObject({
			action: "memory_viewed",
			adminClerkUserId: clerkIdOf(ADMIN),
			at: Date.now(),
			targetClerkUserId: clerkIdOf(1),
		});
		expect(rows[1]).toMatchObject({ targetClerkUserId: clerkIdOf(5) });
	});

	it("is read-only: the audit row is the only write", async () => {
		const sister = await item("Their sister is Ama.", { type: "person" });
		await profileWith([line("Ama, their sister.", [sister])]);
		const memoryTables = () =>
			user.root.run(async (ctx) => ({
				items: await ctx.db.query("memory_items").take(50),
				profiles: await ctx.db.query("memory_profiles").take(5),
				queue: await ctx.db.query("memory_profile_queue").take(5),
			}));
		const before = await memoryTables();

		await view();

		expect(await memoryTables()).toEqual(before);
	});
});

describe("viewUserMemory: what it shows", () => {
	it("shows each item's type, source, stated or guessed, status and version, with its version chain", async () => {
		const sessionId = await session();
		const first = await item("Their brother is Kofi.", {
			latest: false,
			sessionId,
			type: "person",
		});
		const second = await item("Their brother is Kwame.", {
			chainId: first,
			sessionId,
			type: "person",
			version: 2,
		});
		const guess = await item("Mornings are hard.", {
			origin: "inferred",
			quote: undefined,
			status: "declined",
		});
		const theirs = await item("They like short replies.", {
			source: { kind: "user" },
			status: "confirmed",
			type: "preference",
		});
		const someoneElse = await asNewUser(2, user.root);
		await someoneElse.root.run((ctx) =>
			ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: someoneElse.profileId,
				importance: 0.5,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "suggested",
				text: "Not theirs.",
				type: "fact",
				version: 1,
			})
		);

		const result = await view();

		expect(result?.personalMemory).toBe(true);
		const chain = result?.chains.find((c) =>
			c.versions.some((v) => v.id === second)
		);
		expect(chain?.versions.map((v) => [v.id, v.version, v.latest])).toEqual([
			[second, 2, true],
			[first, 1, false],
		]);
		expect(chain?.versions[0]).toMatchObject({
			inReach: true,
			origin: "stated",
			sessionId,
			source: { kind: "session" },
			status: "suggested",
			text: "Their brother is Kwame.",
			type: "person",
		});
		// An older version and a declined guess are kept, but no reader holds them.
		expect(chain?.versions[1]?.inReach).toBe(false);
		const declined = result?.chains
			.flatMap((c) => c.versions)
			.find((v) => v.id === guess);
		expect(declined).toMatchObject({
			inReach: false,
			origin: "inferred",
			status: "declined",
		});
		const told = result?.chains
			.flatMap((c) => c.versions)
			.find((v) => v.id === theirs);
		expect(told).toMatchObject({
			source: { kind: "user" },
			status: "confirmed",
			type: "preference",
		});
		expect(told?.sessionId).toBeUndefined();
		expect(shownIds(result)).toHaveLength(4);
		// The session behind them, by id and date, without its words.
		expect(result?.sessions).toContainEqual({
			createdAt: Date.now(),
			entryType: "open_prompt",
			id: sessionId,
		});
		expect(JSON.stringify(result?.sessions)).not.toContain("rawInput");
	});

	it("shows the memory profile with each line's evidence, and whether readers see it", async () => {
		const sister = await item("Their sister is Ama.", { type: "person" });
		const declined = await item("They avoid their dad.", {
			origin: "inferred",
			status: "declined",
		});
		await profileWith([
			line("Ama, their sister.", [sister]),
			line("Distant from their dad.", [declined]),
		]);

		const result = await view();

		expect(result?.profile).toMatchObject({
			calibration: "Short replies land best.",
			version: 3,
			writerVersion: "profile-v1-test",
		});
		expect(result?.profile?.lines).toEqual([
			expect.objectContaining({
				evidence: [sister],
				section: "people",
				shown: true,
				text: "Ama, their sister.",
			}),
			expect.objectContaining({
				evidence: [declined],
				shown: false,
				text: "Distant from their dad.",
			}),
		]);
	});

	it("shows emotional signatures with the sessions they cite, and whether readers see them", async () => {
		const [a, b] = [await session(), await session()];
		const signature = (text: string, runAt: number) =>
			user.root.run((ctx) =>
				ctx.db.insert("signature_insights", {
					citedSessionIds: [a, b],
					emotionalProfileId: user.profileId,
					runAt,
					text,
					writtenAt: Date.now(),
				})
			);
		await signature("Relief tends to follow a walk.", Date.now());
		// Past the newest six readers read: kept, but never shown.
		for (let i = 1; i <= 6; i++) {
			await signature(`Older ${i}.`, Date.now() - i);
		}

		const free = await view();
		expect(free?.signatures[0]).toEqual({
			sessionIds: [a, b],
			shown: false,
			text: "Relief tends to follow a walk.",
			writtenAt: Date.now(),
		});
		expect(free?.sessions.map((s) => s.id)).toEqual(
			expect.arrayContaining([a, b])
		);

		plus.on = true;
		const shown = (await view())?.signatures.map((s) => [s.text, s.shown]);
		expect(shown?.[0]).toEqual(["Relief tends to follow a walk.", true]);
		expect(shown?.at(-1)).toEqual(["Older 6.", false]);
	});

	it("shows an expired item, held by no reader", async () => {
		const expired = await item("An interview on Thursday.", {
			expiresAt: Date.now() - 1,
		});

		const shown = (await view())?.chains[0]?.versions[0];

		expect(shown).toMatchObject({
			expiresAt: Date.now() - 1,
			id: expired,
			inReach: false,
		});
	});

	it("says when it read fewer items than memory keeps", async () => {
		const sessionId = await session();
		await user.root.run(async (ctx) => {
			for (let i = 0; i < 500; i++) {
				await ctx.db.insert("memory_items", {
					createdAt: Date.now(),
					emotionalProfileId: user.profileId,
					importance: 0.5,
					lastSeenAt: Date.now(),
					latest: true,
					origin: "stated",
					sessionId,
					sightings: 1,
					source: { kind: "session" },
					status: "suggested",
					text: `Item ${i}.`,
					type: "fact",
					version: 1,
				});
			}
		});

		const capped = await view();
		expect(capped?.itemsCapped).toBe(true);
		expect(shownIds(capped)).toHaveLength(500);
	});
});

describe("viewUserMemory: what it never shows", () => {
	it("hides a forgotten item inside its undo window, every version and every line citing it", async () => {
		const sessionId = await session();
		const first = await item("Their dog is Max.", { latest: false, sessionId });
		const newest = await item("Their dog is Rex.", {
			chainId: first,
			sessionId,
			version: 2,
		});
		const kept = await item("They work nights.");
		await profileWith([
			line("A dog called Rex.", [newest]),
			line("Rex, and nights at work.", [newest, kept]),
			line("Night shifts.", [kept]),
		]);

		const { forgetId } = await user.t.mutation(api.memory.remember.forget, {
			itemId: newest,
		});
		const hidden = await view();

		expect(shownIds(hidden)).toEqual([kept]);
		expect(hidden?.profile?.lines.map((l) => l.text)).toEqual([
			"Night shifts.",
		]);
		expect(JSON.stringify(hidden)).not.toMatch(/Rex|Max/);

		// Undone inside the window, it is theirs again.
		await user.t.mutation(api.memory.remember.undoForget, { forgetId });
		expect(shownIds(await view())).toEqual(
			expect.arrayContaining([newest, first, kept])
		);
	});

	it("never shows an item resting on a crisis session, or a line or insight citing one", async () => {
		const crisis = await session({ safeguardLevel: "crisis" });
		const fromCrisis = await item("Said in crisis.", { sessionId: crisis });
		const calm = await item("Their sister is Ama.");
		await profileWith([line("From the crisis.", [fromCrisis])]);
		const calmSession = await session();
		await user.root.run((ctx) =>
			ctx.db.insert("signature_insights", {
				citedSessionIds: [crisis, calmSession],
				emotionalProfileId: user.profileId,
				runAt: Date.now(),
				text: "Cites a crisis.",
				writtenAt: Date.now(),
			})
		);

		const result = await view();

		expect(shownIds(result)).toEqual([calm]);
		expect(result?.profile?.lines).toEqual([]);
		expect(result?.signatures).toEqual([]);
		expect(result?.sessions.map((s) => s.id)).not.toContain(crisis);
	});

	it("shows nothing of their memory while personal memory is off", async () => {
		const sister = await item("Their sister is Ama.");
		await profileWith([line("Ama.", [sister])]);
		await setMemory(false);

		const result = await view();

		expect(result).toEqual({
			chains: [],
			itemsCapped: false,
			personalMemory: false,
			profile: null,
			sessions: [],
			signatures: [],
		});
	});
});

describe("the gate's admin exception", () => {
	it("gives every version and declined item to the admin reader alone", async () => {
		await item("Their sister is Ama.");
		// Loaded here: a static import would load the mocked modules before
		// their factories' helpers.
		const { adminMemory, memoryAccess } = await import("../memory/gate");
		const asReader = (reader: "admin" | "mirror" | "rememberScreen") =>
			user.root.run(async (ctx) =>
				adminMemory(ctx, await memoryAccess(ctx, user.profileId, reader))
			);

		await expect(asReader("admin")).resolves.toMatchObject({
			items: [expect.objectContaining({ inReach: true })],
		});
		await expect(asReader("mirror")).rejects.toThrow(/admin reader/);
		await expect(asReader("rememberScreen")).rejects.toThrow(/admin reader/);
	});
});
