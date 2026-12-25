// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asNewUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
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

/**
 * The same roster and profiles at both paths: shipped builds call the first for
 * as long as they're supported (store-gap), v1 builds the second (ADR 0019).
 */
const PATHS = {
	"xolacerChat (shipped builds)": {
		directory: api.xolacerChat.directory,
		generatePhotoUploadUrl: api.xolacerChat.generatePhotoUploadUrl,
		myProfile: api.xolacerChat.myXolacerProfile,
		profile: api.xolacerChat.xolacerProfile,
		publishProfile: api.xolacerChat.publishProfile,
		setActive: api.xolacerChat.setXolacerActive,
		setPhoto: api.xolacerChat.setXolacerPhoto,
		upsertMyProfile: api.xolacerChat.upsertMyXolacerProfile,
	},
	"xolacers/ (v1 builds)": {
		directory: api.xolacers.roster.directory,
		generatePhotoUploadUrl: api.xolacers.myProfile.generatePhotoUploadUrl,
		myProfile: api.xolacers.myProfile.myProfile,
		profile: api.xolacers.roster.profile,
		publishProfile: api.xolacers.myProfile.publishProfile,
		setActive: api.xolacers.myProfile.setActive,
		setPhoto: api.xolacers.myProfile.setPhoto,
		upsertMyProfile: api.xolacers.myProfile.upsertMyProfile,
	},
};

describe.each(Object.entries(PATHS))("%s", (_name, paths) => {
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
		expect(await seeker.t.query(paths.directory, {})).toEqual([]);
		expect(
			await seeker.t.query(paths.profile, { xolacerProfileId })
		).toBeNull();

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
		expect(await seeker.t.query(paths.directory, {})).toEqual([
			{ ...publicCard, atCapacity: false },
		]);
		const opened = {
			...publicCard,
			available: true,
			canRate: false,
			conversation: null,
			isSelf: false,
		};
		expect(
			await seeker.t.query(paths.profile, { now: NOW, xolacerProfileId })
		).toEqual(opened);

		await river.t.mutation(paths.setActive, { active: false });
		expect(await seeker.t.query(paths.directory, {})).toEqual([]);
		expect(await seeker.t.query(paths.profile, { xolacerProfileId })).toEqual({
			...opened,
			available: false,
		});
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
				reason: { message: "Not a xolacer" },
				status: "rejected",
			});
		}
		expect(await camper.t.query(paths.myProfile, {})).toBeNull();
	});
});
