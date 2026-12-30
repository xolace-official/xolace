// @vitest-environment edge-runtime

import { MockEmbeddingModelV3 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedMetadata, seedSession } from "./fixtures.helpers";
import { asNewUser, type SeededUser } from "./harness.helpers";
import { aggregatesMock, ragMock, rateLimiterMock } from "./mocks.helpers";

const RAW_TEXT = "Work has eaten every evening this month";

const stub = vi.hoisted(() => ({
	added: [] as { key: string; text: string }[],
	captured: [] as { event: string; properties: Record<string, unknown> }[],
	deleted: [] as string[],
	hits: {} as Record<string, number>,
	present: new Set<string>(),
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../posthog", () => ({
	posthog: {
		capture: (_ctx: unknown, e: (typeof stub.captured)[number]) => {
			stub.captured.push(e);
			return Promise.resolve();
		},
	},
}));
vi.mock("../presence", async (orig) => ({
	...(await orig<typeof import("../presence")>()),
	presentProfileIds: async () => stub.present,
}));
vi.mock("../rag", () => {
	const base = ragMock();
	return {
		...base,
		rag: {
			...base.rag,
			add: (
				_ctx: unknown,
				args: { namespace: string; key: string; text: string }
			) => {
				if (args.namespace === "xolacer") {
					stub.added.push({ key: args.key, text: args.text });
				}
				return Promise.resolve();
			},
			deleteByKey: (_ctx: unknown, args: { key: string }) => {
				stub.deleted.push(args.key);
				return Promise.resolve();
			},
			options: {
				...base.rag.options,
				textEmbeddingModel: new MockEmbeddingModelV3({
					doEmbed: async ({ values }) => ({
						embeddings: values.map(() => [0]),
						warnings: [],
					}),
				}),
			},
			search: (_ctx: unknown, args: { namespace: string }) => {
				if (args.namespace !== "xolacer") {
					return Promise.resolve({ entries: [], results: [] });
				}
				const keys = Object.keys(stub.hits);
				return Promise.resolve({
					entries: keys.map((key) => ({ entryId: `e_${key}`, key, text: "" })),
					results: keys.map((key) => ({
						entryId: `e_${key}`,
						score: stub.hits[key],
					})),
				});
			},
		},
	};
});

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
	process.env.XOLACER_CHAT_ENABLED = "true";
	vi.stubEnv("CHAT_V1_LIVE", "false");
	stub.hits = {};
	stub.present = new Set();
	stub.added = [];
	stub.deleted = [];
	stub.captured = [];
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

let nextUser = 2;
async function seedXolacer(
	seeker: SeededUser,
	fields: Partial<Doc<"xolacer_profiles">> = {}
): Promise<Id<"emotional_profiles">> {
	const user = nextUser;
	nextUser += 1;
	const { profileId, userId } = await asNewUser(user, seeker.root);
	await seeker.root.run(async (ctx) => {
		await ctx.db.patch("users", userId, { isXolacer: true });
		await ctx.db.insert("xolacer_profiles", {
			active: true,
			bio: "I've sat where you are.",
			complete: true,
			createdAt: Date.now(),
			displayName: `X${profileId.slice(-4)}`,
			emotionalProfileId: profileId,
			photoUrl: "https://example.com/p.png",
			specialties: ["burnout"],
			updatedAt: Date.now(),
			...fields,
		});
	});
	return profileId;
}

async function seekerSession(
	metadata: Partial<Doc<"emotional_metadata">> = {
		suggestedSpecialty: "burnout",
	}
) {
	const seeker = await asNewUser(1);
	const sessionId = await seedSession(seeker.root, seeker.profileId, {
		rawInput: RAW_TEXT,
		state: "completed",
	});
	await seedMetadata(seeker.root, sessionId, seeker.profileId, metadata);
	return { seeker, sessionId };
}

const suggest = (seeker: SeededUser, sessionId: Id<"sessions">) =>
	seeker.t.action(api.ai.xolacers.suggest.sessionSuggestion, { sessionId });

describe("xolacer suggestion on meaning", () => {
	it("logs the best score and the fallback, never who was chosen (#574)", async () => {
		const { seeker, sessionId } = await seekerSession();
		const a = await seedXolacer(seeker);
		const b = await seedXolacer(seeker);
		stub.hits = { [a]: 0.29, [b]: 0.25 };

		await suggest(seeker, sessionId);
		expect(stub.captured).toEqual([
			{
				distinctId: seeker.profileId,
				event: "xolacer_suggestion_ranked",
				properties: {
					candidates: 2,
					fallback: true,
					search: "ran",
					topScore: 0.29,
				},
			},
		]);
		expect(JSON.stringify(stub.captured)).not.toMatch(new RegExp(`${a}|${b}`));
	});

	it("meaning never lets an ineligible xolacer through", async () => {
		const { seeker, sessionId } = await seekerSession();
		const paused = await seedXolacer(seeker, { active: false });
		const otherSpecialty = await seedXolacer(seeker, {
			specialties: ["grief"],
		});
		const lowRated = await seedXolacer(seeker, {
			ratingCount: 5,
			ratingSum: 10,
		});
		const alreadyAsked = await seedXolacer(seeker);
		await seeker.root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				requestedAt: Date.now(),
				status: "closed",
				userProfileId: seeker.profileId,
				xolacerProfileId: alreadyAsked,
			})
		);
		const eligible = await seedXolacer(seeker);
		stub.hits = {
			[paused]: 0.9,
			[otherSpecialty]: 0.9,
			[lowRated]: 0.9,
			[alreadyAsked]: 0.9,
			[eligible]: 0.31,
		};

		expect((await suggest(seeker, sessionId))?.xolacerProfileId).toBe(eligible);
	});
});

describe("which builds are offered a Xolacer (ADR 0019)", () => {
	it("is those whose chat is open, told apart by what they call", async () => {
		const { seeker, sessionId } = await seekerSession();
		const river = await seedXolacer(seeker);
		const offered = async () =>
			(
				await Promise.all([
					seeker.t.query(api.xolacerChat.sessionSuggestion, { sessionId }),
					suggest(seeker, sessionId),
					seeker.t.action(api.ai.xolacers.suggest.sessionOffer, { sessionId }),
				])
			).map((offer) => offer?.xolacerProfileId ?? null);

		expect(await offered()).toEqual([river, river, null]);
		vi.stubEnv("CHAT_V1_LIVE", "true");
		expect(await offered()).toEqual([null, null, river]);
	});

	it("offers Chat v1's nobody while they wait to be checked, and others' as ever", async () => {
		const { seeker, sessionId } = await seekerSession();
		const river = await seedXolacer(seeker);
		await seeker.root.run((ctx) =>
			ctx.db.insert("moderation_sign_in_checks", {
				askedAt: Date.now(),
				profileId: seeker.profileId,
				waitsUntil: Date.now() + 60_000,
			})
		);
		const offered = async () => [
			await seeker.t.query(api.xolacerChat.specialtySuggestion, {
				specialty: "burnout",
			}),
			await seeker.t.action(api.ai.xolacers.suggest.sessionOffer, {
				sessionId,
			}),
		];
		expect((await offered())[0]?.xolacerProfileId).toBe(river);
		vi.stubEnv("CHAT_V1_LIVE", "true");
		expect(await offered()).toEqual([null, null]);
	});

	it("offers Chat v1 nobody who isn't a Xolacer any more", async () => {
		const { seeker, sessionId } = await seekerSession();
		const river = await seedXolacer(seeker);
		await seeker.root.run(async (ctx) => {
			const user = await ctx.db
				.query("users")
				.withIndex("by_emotional_profile", (q) =>
					q.eq("emotionalProfileId", river)
				)
				.unique();
			await ctx.db.patch("users", user?._id as Id<"users">, {
				isXolacer: false,
			});
		});
		const offered = async () => [
			await seeker.t.action(api.ai.xolacers.suggest.sessionOffer, {
				sessionId,
			}),
			await seeker.t.query(api.xolacerChat.specialtySuggestion, {
				specialty: "burnout",
			}),
		];

		// Builds on Stream are told what they always were.
		expect((await offered())[1]?.xolacerProfileId).toBe(river);
		vi.stubEnv("CHAT_V1_LIVE", "true");
		expect(await offered()).toEqual([null, null]);
	});
});
