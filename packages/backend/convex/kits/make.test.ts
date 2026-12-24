// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { PieceWordsCheck } from "../ai/pieces/check";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import type { FakeRagEntry } from "../test/mocks.helpers";
import type { MadeFrom, MadeItem } from "./validators";

/** Making a kit from their own tools (#1238) or from scratch (#1239): the offer, the draft and the save. */

const store = vi.hoisted(() => new Map<string, FakeRagEntry>());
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
vi.mock("../rag", async () => (await mocks()).ragFake(store));
vi.mock("../revenuecat", async () => (await mocks()).revenuecatMock(false));
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	pushNotifications: { removeToken: async () => null },
}));

const model = vi.hoisted(() => ({ calls: [] as string[], reply: "" }));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: (args: { messages: { content: string }[]; system: string }) => {
				model.calls.push(`${args.system}\n${args.messages[0]?.content}`);
				return model.reply === ""
					? Promise.reject(new Error("model down"))
					: Promise.resolve({
							content: [{ text: model.reply, type: "text" }],
							id: `msg_${model.calls.length}`,
							usage: { input_tokens: 900, output_tokens: 200 },
						});
			},
		},
	}),
}));

const care = vi.hoisted(() => ({
	asked: [] as string[],
	says: { kind: "pass" } as PieceWordsCheck,
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: (parts: string[]) => {
		care.asked.push(...parts);
		return Promise.resolve(care.says);
	},
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 20, 15);
const TODAY = Date.UTC(2026, 11, 20);

const REPLY = {
	cover: "ember",
	flags: [
		{
			name: "Call someone who makes you laugh",
			says: ["Kofi", "Ama"],
			slot: "someone who makes you laugh",
			tool: 2,
			why: ["names_person"],
		},
		{
			tool: 3,
			whenToUse: "When your thoughts start racing",
			why: ["names_condition"],
		},
	],
	forWhen: "The night before an exam",
	name: "Exam night",
	needs: ["exams", "not-a-need"],
};

beforeEach(() => {
	captured.length = 0;
	model.calls.length = 0;
	model.reply = JSON.stringify(REPLY);
	care.asked.length = 0;
	care.says = { kind: "pass" };
	store.clear();
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

type Tool = NonNullable<Doc<"memory_items">["tool"]>;

const TOOLS: Tool[] = [
	{
		howToTell: "your shoulders drop",
		name: "your walk round the block",
		steps: ["Shoes on"],
		whenToUse: "when your chest goes tight",
	},
	{ name: "Call Kofi", steps: [], whenToUse: "When I'm in my own head" },
	{
		name: "Three slow breaths",
		steps: [],
		whenToUse: "When my anxiety disorder flares up",
	},
];

/** Their own tools, the first `helped` of them credited with a lighter answer. */
async function withTools(
	u: SeededUser,
	{ helped = 3, tools = TOOLS }: { helped?: number; tools?: Tool[] } = {}
) {
	u.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	const cardId = await answered(u, "lighter", NOW - 5 * 24 * HOUR);
	await u.root.run(async (ctx) => {
		await ctx.db.insert("kit_needs", {
			active: true,
			label: "Exams",
			order: 0,
			slug: "exams",
			updatedAt: NOW,
			updatedBy: "test",
		});
		for (const [at, tool] of tools.entries()) {
			const itemId = await ctx.db.insert("memory_items", {
				createdAt: NOW - HOUR,
				emotionalProfileId: u.profileId,
				importance: 0.9 - at / 100,
				lastSeenAt: NOW - HOUR,
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: tool.name ?? "",
				tool,
				type: "tool",
				version: 1,
			});
			if (at < helped) {
				await ctx.db.insert("memory_outcome_events", {
					answer: "lighter",
					cardId,
					createdAt: NOW - HOUR,
					emotionalProfileId: u.profileId,
					importance: 0.9,
					itemId,
				});
			}
		}
	});
}

const answered = (
	u: SeededUser,
	userResponse: Doc<"follow_up_cards">["userResponse"],
	resolvedAt: number
): Promise<Id<"follow_up_cards">> =>
	u.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: "How's it sitting now?",
			createdAt: resolvedAt - HOUR,
			emotionalProfileId: u.profileId,
			escalationDerived: false,
			resolvedAt,
			status: "resolved",
			tier: "standard",
			userResponse,
		})
	);

const plain = (name: string, more: Partial<MadeItem> = {}): MadeItem =>
	({
		draftedBy: "maker",
		howToTell: "",
		kind: "plain",
		name,
		steps: [],
		whenToUse: "When it all gets loud",
		...more,
	}) as MadeItem;

const KIT = {
	coverKey: "ember",
	forWhen: "The night before an exam",
	from: "tools" as MadeFrom,
	items: [
		plain("Walk the long way round"),
		plain("Call Kofi", { keptFlags: ["names_person"] }),
		plain("Make tea", { steps: ["Kettle on", "  "] }),
	],
	name: "Exam night",
	needs: ["exams"],
	prompted: true,
	todayStartsAt: TODAY,
};

const saved = async (u: SeededUser, kit: Partial<typeof KIT> = {}) => {
	const result = await u.t.mutation(api.kits.make.save, { ...KIT, ...kit });
	if (!result.ok) {
		throw new Error(`not saved: ${result.code}`);
	}
	return result;
};

const kitRows = (u: SeededUser) =>
	u.root.run(async (ctx) => ({
		installs: (await ctx.db.query("kit_installs").collect()).length,
		kits: (await ctx.db.query("kits").collect()).length,
		versions: (await ctx.db.query("kit_versions").collect()).length,
	}));
const NO_KITS = { installs: 0, kits: 0, versions: 0 };

const settle = (u: SeededUser) =>
	u.root.finishAllScheduledFunctions(vi.runAllTimers);

describe("the offer to make a kit", () => {
	it("stays away with too few that help, with memory off and with kits off", async () => {
		const u = await asNewUser();
		await withTools(u, { helped: 2 });
		expect(await u.t.query(api.kits.make.offer, { now: NOW })).toBeNull();

		const v = await asNewUser();
		await withTools(v);
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await v.t.query(api.kits.make.offer, { now: NOW })).toBeNull();
		vi.unstubAllEnvs();
		await v.t.mutation(api.preferences.update, {
			personalMemoryEnabled: false,
		});
		expect(await v.t.query(api.kits.make.offer, { now: NOW })).toBeNull();
	});
});

describe("ai.kits.draft", () => {
	it("drafts from their tools, flags wording as suggestions, records its cost and stores nothing", async () => {
		const u = await asNewUser();
		await withTools(u);

		const result = await u.t.action(api.ai.kits.draft, { from: "tools" });

		expect(result).toMatchObject({
			draft: {
				coverKey: "ember",
				forWhen: "The night before an exam",
				items: [
					{
						draftedBy: "maker",
						howToTell: "Your shoulders drop",
						name: "Walk round the block",
						whenToUse: "When your chest goes tight",
					},
					{
						draftedBy: "maker",
						name: "Call Kofi",
						suggestion: {
							action: {
								kind: "reach_out",
								slot: "someone who makes you laugh",
							},
							flags: ["names_person"],
							name: "Call someone who makes you laugh",
							says: ["Kofi"],
						},
					},
					{
						name: "Three slow breaths",
						suggestion: {
							flags: ["names_condition"],
							whenToUse: "When your thoughts start racing",
						},
						whenToUse: "When my anxiety disorder flares up",
					},
				],
				name: "Exam night",
				needs: ["exams"],
			},
			ok: true,
			wordsChecked: true,
		});
		expect(await kitRows(u)).toEqual(NO_KITS);
		const costs = await u.root.run((ctx) =>
			ctx.db.query("memory_cost_events").collect()
		);
		expect(costs).toMatchObject([{ feature: "kit_draft" }]);
	});

	it("leaves a vent or reflection item's words out of the draft's prompt", async () => {
		const u = await asNewUser();
		await withTools(u, {
			tools: [
				...TOOLS,
				{
					name: "Say the unsayable",
					opens: { kind: "vent" },
					steps: [],
					whenToUse: "After dad rings",
				},
				{
					name: "Write to my old self",
					opens: { kind: "reflection" },
					steps: [],
					whenToUse: "On the bad anniversary",
				},
			],
		});

		const result = await u.t.action(api.ai.kits.draft, { from: "tools" });

		expect(result.ok && result.draft.items.map((i) => i.kind)).toEqual([
			"plain",
			"plain",
			"plain",
			"vent",
			"reflection",
		]);
		expect(model.calls).toHaveLength(1);
		expect(model.calls[0]).toContain("Call Kofi");
		for (const words of [
			"Say the unsayable",
			"After dad rings",
			"Write to my old self",
			"On the bad anniversary",
		]) {
			expect(model.calls[0]).not.toContain(words);
		}
	});
});

describe("ai.kits.draft from scratch", () => {
	const ASK = {
		forWhen: "Nights I can't switch off",
		from: "scratch" as const,
		needs: ["exams", "unknown"],
	};
	const withExercise = (u: SeededUser) =>
		u.root.run((ctx) =>
			ctx.db.insert("exercises", {
				active: true,
				createdAt: NOW,
				estimatedMinutes: 2,
				intensityRange: { max: 10, min: 0 },
				steps: [{ content: "Breathe in.", order: 1, type: "breath" }],
				targetEmotions: ["anxious"],
				title: "slow_it_down",
				type: "breathing",
				updatedAt: NOW,
			})
		);

	it("drafts nothing from a line that reads as a crisis, raises it once, and sends no event", async () => {
		const u = await asNewUser();
		await withTools(u);
		await withExercise(u);
		care.says = { kind: "crisis" };

		const ask = () => u.t.action(api.ai.kits.draft, ASK);
		expect(await ask()).toEqual({ code: "crisis", ok: false });
		expect(await ask()).toEqual({ code: "crisis", ok: false });

		expect(care.asked).toEqual([ASK.forWhen, ASK.forWhen]);
		expect(model.calls).toHaveLength(0);
		expect(captured).toEqual([]);
		const raised = await u.root.run((ctx) =>
			ctx.db.query("escalation_events").collect()
		);
		expect(raised).toMatchObject([
			{ actionTaken: "crisis_line_presented", source: "kit" },
		]);
		expect(JSON.stringify(raised)).not.toContain(ASK.forWhen);
	});
});

describe("saving a made kit", () => {
	it("makes the kit, its first version and the maker's copy, each item their tool", async () => {
		const u = await asNewUser();
		await withTools(u);

		const { kitId } = await saved(u);

		expect(await kitRows(u)).toEqual({ installs: 1, kits: 1, versions: 1 });
		const page = await u.t.query(api.kits.page.get, { kitId, now: NOW });
		expect(page).toMatchObject({
			installed: { tools: [{}, {}, {}] },
			isMaker: true,
			kit: {
				items: [
					{ name: "Walk the long way round" },
					{ name: "Call Kofi" },
					{ name: "Make tea", steps: ["Kettle on"] },
				],
				name: "Exam night",
				version: 1,
			},
		});
		const { flags, tools } = await u.root.run(async (ctx) => {
			const items = await ctx.db.query("memory_items").collect();
			const version = await ctx.db.query("kit_versions").first();
			return {
				flags: version?.items.map((i) => i.keptFlags ?? []),
				tools: items.filter((i) => i.fromKit),
			};
		});
		expect(flags).toEqual([[], ["names_person"], []]);
		expect(tools.map((t) => [t.text, t.status])).toEqual([
			["Walk the long way round", "confirmed"],
			["Call Kofi", "confirmed"],
			["Make tea", "confirmed"],
		]);
		expect(await u.t.query(api.kits.mine.made, {})).toMatchObject([
			{ kit: { id: kitId, name: "Exam night" }, state: "draft" },
		]);
		expect((await u.t.query(api.kits.mine.list, {}))?.installed).toMatchObject([
			{ kit: { id: kitId }, madeByYou: true },
		]);
	});

	it("refuses a kit past its limits, with content that's gone, or with kits off, keeping nothing", async () => {
		const u = await asNewUser();
		await withTools(u);
		const save = (kit: Partial<typeof KIT>) =>
			u.t.mutation(api.kits.make.save, { ...KIT, ...kit });
		const nine = Array.from({ length: 9 }, (_, i) => plain(`Step ${i}`));
		const gone = {
			contentKey: "no-such-exercise",
			kind: "exercise",
		} as Partial<MadeItem>;

		for (const kit of [
			{ items: KIT.items.slice(0, 2) },
			{ items: nine },
			{ items: [...KIT.items, plain("  ")] },
			{ name: "x".repeat(41) },
			{ needs: [] },
			{ needs: ["unknown"] },
		]) {
			expect(await save(kit)).toEqual({ code: "invalid", ok: false });
		}
		expect(await save({ items: [...KIT.items, plain("Reset", gone)] })).toEqual(
			{ code: "unavailable", ok: false }
		);
		expect(await save({ from: "remix" })).toEqual({
			code: "closed",
			ok: false,
		});
		vi.stubEnv("KITS_ENABLED", "false");
		expect(await save({})).toEqual({ code: "closed", ok: false });
		expect(await kitRows(u)).toEqual(NO_KITS);
	});

	it("is closed to everyone else until it's shared", async () => {
		const u = await asNewUser();
		await withTools(u);
		const { kitId } = await saved(u);
		const { t: other } = await asNewUser(2, u.root);

		expect(await other.query(api.kits.page.get, { kitId, now: NOW })).toEqual({
			kind: "closed",
		});
		expect(
			await other.mutation(api.kits.install.add, { kitId, source: "shelf" })
		).toEqual({ code: "closed", ok: false });
	});
});

describe("a made kit goes with its maker's wishes", () => {
	it("a kit whose review is over still outlives its maker's copy", async () => {
		const u = await asNewUser();
		await withTools(u);
		const { installId, kitId } = await saved(u);
		await u.root.run((ctx) =>
			ctx.db.patch("kits", kitId, { submittedAt: Date.now() })
		);

		await u.t.mutation(api.kits.install.uninstall, { installId });
		await settle(u);

		const kept = { installs: 0, kits: 1, versions: 1 };
		expect(await kitRows(u)).toEqual(kept);
		expect(await u.t.query(api.kits.mine.made, {})).toMatchObject([
			{ state: "none" },
		]);

		// A draft made since still goes, past the one that stays.
		const draft = await saved(u);
		await u.t.mutation(api.kits.install.uninstall, {
			installId: draft.installId,
		});
		await settle(u);
		expect(await kitRows(u)).toEqual(kept);
	});

	it("the data wipe and account deletion take its words", async () => {
		for (const erase of ["wipe", "delete"] as const) {
			const u = await asNewUser();
			await withTools(u);
			await saved(u);

			if (erase === "wipe") {
				await u.root.mutation(internal.jobs.dataWipe.wipe, {
					emotionalProfileId: u.profileId,
				});
			} else {
				await u.root.run((ctx) =>
					ctx.db.patch("users", u.userId, { accountStatus: "purging" })
				);
				await u.root.mutation(internal.jobs.accountDeletion.purgeUser, {
					userId: u.userId,
				});
			}
			await settle(u);

			expect(await kitRows(u)).toEqual(NO_KITS);
		}
	});
});

describe("the check of a line before a save", () => {
	const crisis = (u: SeededUser, forWhen: string) =>
		u.t.action(api.kits.care.check, { forWhen });
	const raised = (u: SeededUser) =>
		u.root.run((ctx) => ctx.db.query("escalation_events").collect());

	it("lets a hard night through, and catches a crisis", async () => {
		const u = await asNewUser();
		await withTools(u);
		const line = "Nights I can't switch off";
		expect(await crisis(u, line)).toEqual({ crisis: false });
		expect(await crisis(u, "  ")).toEqual({ crisis: false });
		expect(await raised(u)).toEqual([]);
		care.says = { kind: "crisis" };
		expect(await crisis(u, line)).toEqual({ crisis: true });
		expect(await raised(u)).toHaveLength(1);
		expect(care.asked).toEqual([line, line]);
	});

	it("still catches a crisis phrase with the check down or the day's checks spent", async () => {
		const u = await asNewUser();
		await withTools(u);
		const heavy = "When I want to kill myself";
		care.says = { kind: "unavailable" };
		expect(await crisis(u, "Sunday evenings")).toEqual({ crisis: false });
		expect(await crisis(u, heavy)).toEqual({ crisis: true });

		care.says = { kind: "pass" };
		for (let i = 0; i < 40; i++) {
			await crisis(u, "Sunday evenings");
		}
		expect(care.asked.length).toBeLessThan(40);
		expect(await crisis(u, heavy)).toEqual({ crisis: true });
	});
});
