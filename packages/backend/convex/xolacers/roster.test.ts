// @vitest-environment edge-runtime
import type { FunctionArgs } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { becomeXolacer } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock());
vi.mock("../presence", async (orig) => ({
	...(await orig<typeof import("../presence")>()),
	presentProfileIds: async () => new Set(),
}));

const NOW = Date.UTC(2026, 11, 10, 12);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(NOW);
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

const cardsOnV1 = async ({ t }: Pick<SeededUser, "t">) => {
	const { xolacers } = await t.query(api.xolacers.roster.directory, {});
	return xolacers.map(({ ask: _, ...card }) => card);
};
const pageOnV1 = async (
	{ t }: Pick<SeededUser, "t">,
	args: FunctionArgs<typeof api.xolacers.roster.profile>
) => {
	const page = await t.query(api.xolacers.roster.profile, args);
	const { ask: _, conversationId: __, ...rest } = page ?? {};
	return page && rest;
};

/**
 * The same roster and profiles at both paths: shipped builds call the first for
 * as long as they're supported (store-gap), v1 builds the second (ADR 0019), which adds whether
 * each can be asked (`ask.test.ts`), and a code to what it refuses.
 */
const PATHS = {
	"xolacerChat (shipped builds)": {
		directory: ({ t }: Pick<SeededUser, "t">) =>
			t.query(api.xolacerChat.directory, {}),
		generatePhotoUploadUrl: api.xolacerChat.generatePhotoUploadUrl,
		live: "false",
		myProfile: api.xolacerChat.myXolacerProfile,
		notXolacer: { message: "Not a xolacer" },
		profile: (
			{ t }: Pick<SeededUser, "t">,
			args: FunctionArgs<typeof api.xolacerChat.xolacerProfile>
		) => t.query(api.xolacerChat.xolacerProfile, args),
		publishProfile: api.xolacerChat.publishProfile,
		setActive: api.xolacerChat.setXolacerActive,
		setPhoto: api.xolacerChat.setXolacerPhoto,
		upsertMyProfile: api.xolacerChat.upsertMyXolacerProfile,
	},
	"xolacers/ (v1 builds)": {
		directory: cardsOnV1,
		generatePhotoUploadUrl: api.xolacers.myProfile.generatePhotoUploadUrl,
		live: "true",
		myProfile: api.xolacers.myProfile.myProfile,
		notXolacer: { data: { code: "not_a_xolacer", message: "Not a xolacer" } },
		profile: pageOnV1,
		publishProfile: api.xolacers.myProfile.publishProfile,
		setActive: api.xolacers.myProfile.setActive,
		setPhoto: api.xolacers.myProfile.setPhoto,
		upsertMyProfile: api.xolacers.myProfile.upsertMyProfile,
	},
};

describe.each(Object.entries(PATHS))("%s", (_name, paths) => {
	beforeEach(() => {
		vi.stubEnv("CHAT_V1_LIVE", paths.live);
	});

	it("takes a Xolacer from setup onto the roster, and off it when they pause", async () => {
		const seeker = await asNewUser(1);
		const river = await asNewUser(2, seeker.root);
		await seeker.root.run((ctx) =>
			ctx.db.patch("users", river.userId, { isXolacer: true })
		);
		const xolacerProfileId = river.profileId;

		await river.t.mutation(paths.upsertMyProfile, {
			bio: "Here to listen.",
			displayName: "River",
			specialties: ["anxiety"],
		});
		await expect(river.t.mutation(paths.publishProfile, {})).rejects.toThrow(
			"Profile is incomplete"
		);
		expect(await paths.directory(seeker)).toEqual([]);
		expect(await paths.profile(seeker, { xolacerProfileId })).toBeNull();

		expect(await river.t.mutation(paths.generatePhotoUploadUrl, {})).toEqual(
			expect.any(String)
		);
		const storageId = await seeker.root.run((ctx) =>
			ctx.storage.store(new Blob(["river"]))
		);
		await river.t.mutation(paths.setPhoto, { storageId });
		await river.t.mutation(paths.publishProfile, {});

		const card = {
			bio: "Here to listen.",
			displayName: "River",
			photoUrl: expect.any(String),
			specialties: ["anxiety"],
		};
		const publicCard = {
			...card,
			present: false,
			ratingCount: 0,
			xolacerProfileId,
			xolacerSince: NOW,
		};
		expect(await river.t.query(paths.myProfile, {})).toEqual({
			...card,
			active: true,
			complete: true,
		});
		expect(await paths.directory(seeker)).toEqual([
			{ ...publicCard, atCapacity: false },
		]);
		const opened = {
			...publicCard,
			available: true,
			canRate: false,
			conversation: null,
			isSelf: false,
		};
		expect(await paths.profile(seeker, { now: NOW, xolacerProfileId })).toEqual(
			opened
		);

		await river.t.mutation(paths.setActive, { active: false });
		expect(await paths.directory(seeker)).toEqual([]);
		expect(await paths.profile(seeker, { xolacerProfileId })).toEqual({
			...opened,
			available: false,
		});
	});

	it("leaves out the viewer, and either side of a blocked pair", async () => {
		const river = await asNewUser(1);
		const sage = await asNewUser(2, river.root);
		const wren = await asNewUser(3, river.root);
		for (const xolacer of [river, sage, wren]) {
			await becomeXolacer(xolacer);
		}
		const rosterOf = async (viewer: SeededUser) => {
			const rows = await paths.directory(viewer);
			return rows.map((row) => row.xolacerProfileId);
		};
		expect(await rosterOf(river)).toEqual([sage.profileId, wren.profileId]);
		expect(await rosterOf(sage)).toEqual([river.profileId, wren.profileId]);

		// River wrote to Sage, so the pair's one row runs from River to Sage.
		const conversationId = await river.root.run((ctx) =>
			ctx.db.insert("xolacer_conversations", {
				requestedAt: NOW,
				status: "open",
				userProfileId: river.profileId,
				xolacerProfileId: sage.profileId,
			})
		);
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await river.t.action(api.xolacerChat.blockConversation, { conversationId });
		vi.stubEnv("CHAT_V1_LIVE", paths.live);

		expect(await rosterOf(river)).toEqual([wren.profileId]);
		expect(await rosterOf(sage)).toEqual([wren.profileId]);
		expect(await rosterOf(wren)).toEqual([river.profileId, sage.profileId]);
	});

	it("lets only a Xolacer write a profile", async () => {
		const camper = await asNewUser(1);
		const storageId = await camper.root.run((ctx) =>
			ctx.storage.store(new Blob(["me"]))
		);

		const writes = [
			camper.t.mutation(paths.upsertMyProfile, { displayName: "Me" }),
			camper.t.mutation(paths.generatePhotoUploadUrl, {}),
			camper.t.mutation(paths.setPhoto, { storageId }),
			camper.t.mutation(paths.publishProfile, {}),
			camper.t.mutation(paths.setActive, { active: true }),
		];
		for (const write of await Promise.allSettled(writes)) {
			expect(write).toMatchObject({
				reason: paths.notXolacer,
				status: "rejected",
			});
		}
		expect(await camper.t.query(paths.myProfile, {})).toBeNull();
	});
});

it("reads a link whose id is no Xolacer's as someone who can't be found", async () => {
	vi.stubEnv("CHAT_V1_LIVE", "true");
	const { profileId, t } = await asNewUser();
	for (const xolacerProfileId of ["not-an-id", profileId.slice(0, -4)]) {
		expect(
			await t.query(api.xolacers.roster.profile, { xolacerProfileId })
		).toBeNull();
	}
});
