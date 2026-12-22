// @vitest-environment edge-runtime
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";

/** Plain items (#1235): a timer's own minutes, a reach out slot's fill. */

const mocks = vi.hoisted(() => () => import("../test/mocks.helpers"));
const captured = vi.hoisted(
	() => [] as { event: string; properties?: Record<string, unknown> }[]
);
vi.mock("../posthog", () => ({
	posthog: {
		capture: (
			_ctx: unknown,
			args: { event: string; properties?: Record<string, unknown> }
		) => {
			captured.push(args);
			return Promise.resolve();
		},
	},
}));
vi.mock("../lib/aggregates", async () => (await mocks()).aggregatesMock());
vi.mock("../rag", async () => (await mocks()).ragMock());
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
// Forgetting starts a purge workflow; the forget itself hides the item at once.
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	class WorkflowManager extends real.WorkflowManager {
		start = () => Promise.resolve("wf_forget" as never);
	}
	return { ...real, WorkflowManager };
});

const NOW = Date.UTC(2026, 11, 20, 12);
const SLOT = "Someone who makes you laugh";
const PHONE_A = "0b6f1c6e-3c2d-4f7a-9a51-2f4b8d1e7c90";
const PHONE_B = "9d2e4a10-77b5-4c3e-8f0a-61c2d9b3e5a4";

beforeEach(() => {
	captured.length = 0;
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const ITEMS = [
	{
		action: { kind: "timer" as const, minutes: 10 },
		howToTell: "You can start the next page",
		kind: "plain" as const,
		name: "Ten minutes away",
		steps: ["Walk round the block"],
		whenToUse: "When revision stops going in",
	},
	{
		action: { kind: "reach_out" as const, slot: SLOT },
		howToTell: "You laughed once",
		kind: "plain" as const,
		name: "Text someone",
		steps: ["Say where you're at"],
		whenToUse: "When it feels like everyone else has it sorted",
	},
	{
		howToTell: "The kettle's on",
		kind: "plain" as const,
		name: "Make tea",
		steps: [],
		whenToUse: "When you need a pause",
	},
];

async function installed(u: SeededUser) {
	const kitId = await u.root.mutation(internal.kits.seed.seedTeamKit, {
		coverKey: "dawn",
		forWhen: "A long night of revision",
		items: ITEMS,
		name: "Revision night",
		needs: [{ label: "Exams", slug: "exams" }],
		section: { line: "From people who've been there", title: "Exam season" },
	});
	const added = await u.t.mutation(api.kits.install.add, {
		kitId,
		source: "shelf",
	});
	if (!added.ok) {
		throw new Error("not added");
	}
	const page = await u.t.query(api.kits.page.get, { kitId });
	if (page.kind !== "shelf") {
		throw new Error("closed");
	}
	const [timer, reachOut, tea] = page.kit.items.map((i) => i.itemKey);
	if (!(timer && reachOut && tea)) {
		throw new Error("items missing");
	}
	return { installId: added.installId, keys: { reachOut, tea, timer }, kitId };
}

async function tools(u: SeededUser, kitId: Id<"kits">) {
	const page = await u.t.query(api.kits.page.get, { kitId, now: NOW });
	return page.kind === "shelf" ? (page.installed?.tools ?? []) : [];
}

async function person(
	u: SeededUser,
	text: string,
	told: { origin: "stated" | "inferred"; status: "confirmed" | "suggested" } = {
		origin: "stated",
		status: "confirmed",
	}
) {
	return await u.root.run((ctx) =>
		ctx.db.insert("memory_items", {
			createdAt: NOW,
			emotionalProfileId: u.profileId,
			importance: 0.5,
			lastSeenAt: NOW,
			latest: true,
			sightings: 1,
			source: { kind: "user" },
			text,
			type: "person",
			version: 1,
			...told,
		})
	);
}

async function memoryOff(u: SeededUser) {
	await u.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", u.profileId))
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				personalMemoryEnabled: false,
			});
		}
	});
}

describe("kits.install.setTimer", () => {
	it("keeps their minutes on their copy, and refuses what isn't a timer or a whole minute in range", async () => {
		const u = await asNewUser();
		const { installId, keys, kitId } = await installed(u);

		const set = (itemKey: string, minutes: number) =>
			u.t.mutation(api.kits.install.setTimer, { installId, itemKey, minutes });

		expect(await set(keys.timer, 25)).toEqual({ ok: true });
		expect(await set(keys.tea, 25)).toEqual({ code: "unavailable", ok: false });
		expect(await set(keys.timer, 0)).toEqual({
			code: "unavailable",
			ok: false,
		});
		expect(await set(keys.timer, 2.5)).toEqual({
			code: "unavailable",
			ok: false,
		});
		expect(await set(keys.timer, 121)).toEqual({
			code: "unavailable",
			ok: false,
		});

		const [timer, reachOut] = await tools(u, kitId);
		expect(timer).toMatchObject({ itemKey: keys.timer, timerMinutes: 25 });
		expect(reachOut?.timerMinutes).toBeUndefined();
		// The maker's version is untouched: updates (#1243) keep the installer's minutes.
		const page = await u.t.query(api.kits.page.get, { kitId });
		expect(page.kind === "shelf" && page.kit.items[0]?.action).toEqual({
			kind: "timer",
			minutes: 10,
		});
	});

	it("is closed for someone else's copy, and when kits are switched off", async () => {
		const u = await asNewUser();
		const other = await asNewUser(2, u.root);
		const { installId, keys } = await installed(u);
		const args = { installId, itemKey: keys.timer, minutes: 5 };

		expect(await other.t.mutation(api.kits.install.setTimer, args)).toEqual({
			code: "closed",
			ok: false,
		});
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await u.t.mutation(api.kits.install.setTimer, args)).toEqual({
			code: "closed",
			ok: false,
		});
	});
});

describe("a reach out slot", () => {
	it("is unfilled after install, and a phone contact stores only 'on a device'", async () => {
		const u = await asNewUser();
		const { installId, keys, kitId } = await installed(u);
		expect((await tools(u, kitId))[1]?.reachOut).toBeUndefined();

		expect(
			await u.t.mutation(api.kits.install.setReachOut, {
				fill: { onDevice: true },
				installId,
				itemKey: keys.reachOut,
			})
		).toEqual({ ok: true });

		expect((await tools(u, kitId))[1]?.reachOut).toEqual({
			kind: "on_device",
		});
		const stored = await u.root.run((ctx) =>
			ctx.db.get("kit_installs", installId)
		);
		expect(stored?.items[1]?.reachOut).toEqual({ onDevice: true });
	});

	it("keeps the filling install's random key, so another phone's fill reads as not this one's", async () => {
		const u = await asNewUser();
		const { installId, keys, kitId } = await installed(u);
		const fillFrom = (deviceKey: string) =>
			u.t.mutation(api.kits.install.setReachOut, {
				fill: { deviceKey, onDevice: true },
				installId,
				itemKey: keys.reachOut,
			});

		expect(await fillFrom(PHONE_A)).toEqual({ ok: true });
		expect((await tools(u, kitId))[1]?.reachOut).toEqual({
			deviceKey: PHONE_A,
			kind: "on_device",
		});

		expect(await fillFrom(PHONE_B)).toEqual({ ok: true });
		expect((await tools(u, kitId))[1]?.reachOut).toEqual({
			deviceKey: PHONE_B,
			kind: "on_device",
		});
	});

	it("takes nothing but a random key as a device key", async () => {
		const u = await asNewUser();
		const { installId, keys } = await installed(u);
		for (const deviceKey of ["+233 20 000 0000", "Kofi", `${PHONE_A}x`]) {
			expect(
				await u.t.mutation(api.kits.install.setReachOut, {
					fill: { deviceKey, onDevice: true },
					installId,
					itemKey: keys.reachOut,
				})
			).toEqual({ code: "unavailable", ok: false });
		}
	});

	it("names their person, and reads unfilled once that person is forgotten", async () => {
		const u = await asNewUser();
		workpoolTest.register(u.root, "memoryWork");
		const { installId, keys, kitId } = await installed(u);
		const ama = await person(u, "Their sister is Ama.");

		expect(
			await u.t.mutation(api.kits.install.setReachOut, {
				fill: { personItemId: ama },
				installId,
				itemKey: keys.reachOut,
			})
		).toEqual({ ok: true });
		expect((await tools(u, kitId))[1]?.reachOut).toEqual({
			kind: "person",
			name: "Their sister is Ama.",
		});

		await u.t.mutation(api.memory.remember.forget, { itemId: ama });

		expect((await tools(u, kitId))[1]?.reachOut).toBeUndefined();
	});

	it("reads unfilled from a person while memory is off, and offers only phone contacts", async () => {
		const u = await asNewUser();
		const { installId, keys, kitId } = await installed(u);
		const ama = await person(u, "Their sister is Ama.");
		expect(
			await u.t.mutation(api.kits.install.setReachOut, {
				fill: { personItemId: ama },
				installId,
				itemKey: keys.reachOut,
			})
		).toEqual({ ok: true });
		expect((await tools(u, kitId))[1]?.reachOut).toEqual({
			kind: "person",
			name: "Their sister is Ama.",
		});

		await memoryOff(u);

		expect((await tools(u, kitId))[1]?.reachOut).toBeUndefined();
		expect(await u.t.query(api.kits.install.people, { now: NOW })).toEqual({
			people: [],
			personalMemory: false,
		});
		expect(
			await u.t.mutation(api.kits.install.setReachOut, {
				fill: { personItemId: ama },
				installId,
				itemKey: keys.reachOut,
			})
		).toEqual({ code: "unavailable", ok: false });
	});

	it("takes only their own told people, and only on a reach out item", async () => {
		const u = await asNewUser();
		const other = await asNewUser(2, u.root);
		const { installId, keys } = await installed(u);
		const ama = await person(u, "Their sister is Ama.");
		const guess = await person(u, "Maybe a flatmate called Kofi.", {
			origin: "inferred",
			status: "suggested",
		});
		const theirs = await person(other, "Their brother is Yaw.");

		expect(await u.t.query(api.kits.install.people, { now: NOW })).toEqual({
			people: [{ id: ama, name: "Their sister is Ama." }],
			personalMemory: true,
		});
		const fill = (personItemId: Id<"memory_items">, itemKey = keys.reachOut) =>
			u.t.mutation(api.kits.install.setReachOut, {
				fill: { personItemId },
				installId,
				itemKey,
			});
		const refused = { code: "unavailable", ok: false };
		expect(await fill(guess)).toEqual(refused);
		expect(await fill(theirs)).toEqual(refused);
		expect(await fill(ama, keys.timer)).toEqual(refused);
	});
});

describe("using a plain item", () => {
	async function used(u: SeededUser, kitId: Id<"kits">) {
		const page = await tools(u, kitId);
		return await u.root.run((ctx) =>
			Promise.all(page.map((t) => ctx.db.get("memory_items", t.toolId)))
		);
	}

	it("runs the timer for their minutes, and marks the timer, reach out and 'I did it'", async () => {
		const u = await asNewUser();
		const { installId, keys, kitId } = await installed(u);
		const read = () =>
			u.t.query(api.kits.itemUse.timer, { installId, itemKey: keys.timer });
		expect(await read()).toEqual({
			minutes: 10,
			name: "Ten minutes away",
			sayable: "Ten minutes away",
		});
		await u.t.mutation(api.kits.install.setTimer, {
			installId,
			itemKey: keys.timer,
			minutes: 25,
		});
		expect(await read()).toEqual({
			minutes: 25,
			name: "Ten minutes away",
			sayable: "Ten minutes away",
		});

		const mark = (
			itemKey: string,
			signal: "timer_done" | "reached_out" | "did_it"
		) =>
			u.t.mutation(api.kits.itemUse.markUsed, { installId, itemKey, signal });
		expect(await mark(keys.timer, "timer_done")).toEqual({ ok: true });
		expect(await mark(keys.reachOut, "reached_out")).toEqual({ ok: true });
		expect(await mark(keys.tea, "did_it")).toEqual({ ok: true });

		expect((await used(u, kitId)).map((t) => t?.usedAt)).toEqual([
			NOW,
			NOW,
			NOW,
		]);
		expect(
			captured
				.filter((c) => c.event === "tool_used")
				.map((c) => [c.properties?.origin, c.properties?.signal])
		).toEqual([
			["kit", "timer_done"],
			["kit", "reached_out"],
			["kit", "did_it"],
		]);
	});

	it("is closed while kits are switched off: no timer, no mark", async () => {
		const u = await asNewUser();
		const { installId, keys, kitId } = await installed(u);
		vi.stubEnv("KITS_ENABLED", "false");

		expect(
			await u.t.query(api.kits.itemUse.timer, {
				installId,
				itemKey: keys.timer,
			})
		).toBeNull();
		expect(
			await u.t.mutation(api.kits.itemUse.markUsed, {
				installId,
				itemKey: keys.timer,
				signal: "timer_done",
			})
		).toEqual({ code: "closed", ok: false });

		vi.unstubAllEnvs();
		expect((await used(u, kitId)).map((t) => t?.usedAt)).toEqual([
			undefined,
			undefined,
			undefined,
		]);
	});

	it("reaches only their own copy, and a signal only the item can give", async () => {
		const u = await asNewUser();
		const other = await asNewUser(2, u.root);
		const { installId, keys, kitId } = await installed(u);

		expect(
			await other.t.query(api.kits.itemUse.timer, {
				installId,
				itemKey: keys.timer,
			})
		).toBeNull();
		expect(
			await other.t.mutation(api.kits.itemUse.markUsed, {
				installId,
				itemKey: keys.timer,
				signal: "timer_done",
			})
		).toEqual({ code: "closed", ok: false });
		expect(
			await u.t.query(api.kits.itemUse.timer, {
				installId,
				itemKey: keys.reachOut,
			})
		).toBeNull();
		expect(
			await u.t.query(api.kits.itemUse.timer, {
				installId: "not-an-install",
				itemKey: keys.timer,
			})
		).toBeNull();
		const refused = { code: "unavailable", ok: false };
		for (const [itemKey, signal] of [
			[keys.tea, "timer_done"],
			[keys.timer, "reached_out"],
			[keys.reachOut, "timer_done"],
		] as const) {
			expect(
				await u.t.mutation(api.kits.itemUse.markUsed, {
					installId,
					itemKey,
					signal,
				})
			).toEqual(refused);
		}

		expect((await used(u, kitId)).map((t) => t?.usedAt)).toEqual([
			undefined,
			undefined,
			undefined,
		]);
	});

	it("answers ok but marks nothing with personal memory off", async () => {
		const u = await asNewUser();
		const { installId, keys, kitId } = await installed(u);
		await memoryOff(u);

		expect(
			await u.t.mutation(api.kits.itemUse.markUsed, {
				installId,
				itemKey: keys.tea,
				signal: "did_it",
			})
		).toEqual({ ok: true });
		expect((await used(u, kitId)).map((t) => t?.usedAt)).toEqual([
			undefined,
			undefined,
			undefined,
		]);
		expect(captured.filter((c) => c.event === "tool_used")).toEqual([]);
	});

	it("marks nothing when the item's tool isn't a kit tool", async () => {
		const u = await asNewUser();
		const { installId, keys } = await installed(u);
		// An entry pointing at one of their own tools (bad data): a copy of the kit tool, not from a kit.
		const own = await u.root.run(async (ctx) => {
			const install = await ctx.db.get("kit_installs", installId);
			const entry = install?.items.find((i) => i.itemKey === keys.tea);
			const kitTool = entry
				? await ctx.db.get("memory_items", entry.toolId)
				: null;
			if (!(install && kitTool)) {
				throw new Error("not installed");
			}
			const { _creationTime, _id, fromKit, ...rest } = kitTool;
			const ownId = await ctx.db.insert("memory_items", rest);
			await ctx.db.patch("kit_installs", installId, {
				items: install.items.map((i) =>
					i.itemKey === keys.tea ? { ...i, toolId: ownId } : i
				),
			});
			return ownId;
		});

		expect(
			await u.t.mutation(api.kits.itemUse.markUsed, {
				installId,
				itemKey: keys.tea,
				signal: "did_it",
			})
		).toEqual({ ok: true });
		const after = await u.root.run((ctx) => ctx.db.get("memory_items", own));
		expect(after?.usedAt).toBeUndefined();
		expect(captured.filter((c) => c.event === "tool_used")).toEqual([]);
	});

	it("can't be reached through memory.tools.markUsed with a bare tool id", async () => {
		const u = await asNewUser();
		const { kitId } = await installed(u);
		const [timerTool, reachOutTool, teaTool] = await tools(u, kitId);
		for (const [tool, signal] of [
			[timerTool, "timer_done"],
			[reachOutTool, "reached_out"],
			[teaTool, "did_it"],
		] as const) {
			expect(
				await u.t.mutation(api.memory.tools.markUsed, {
					signal,
					toolId: tool?.toolId as Id<"memory_items">,
				})
			).toBeNull();
		}

		expect((await used(u, kitId)).map((t) => t?.usedAt)).toEqual([
			undefined,
			undefined,
			undefined,
		]);
		expect(captured.filter((c) => c.event === "tool_used")).toEqual([]);
	});
});
