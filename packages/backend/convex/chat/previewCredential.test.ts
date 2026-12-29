// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { pushNotifications } from "../lib/pushNotifications";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import { PUSH_CLOCK, phoneOf } from "../test/push.helpers";
import {
	type Chat,
	credentialOf,
	issue,
	openChat,
	preview,
	said,
	stopSeeker,
	tokenOf,
} from "../test/pushRoutes.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());

const HOUR = 3_600_000;
const CREDENTIAL = /^[A-Za-z0-9_-]{43}$/;
const DEAD = {
	answer: { code: "unauthorized", result: "refused" },
	status: 401,
};

/** Whether the seeker's credential opens what the Xolacer sent them. */
async function opens(chat: Chat, credential = chat.seekerKey) {
	const itemId = await said(chat);
	return (await preview(chat.root, credential, itemId)).answer.result;
}
/** One that has died, whatever is asked with it. */
const isDead = async (chat: Chat, credential = chat.seekerKey) =>
	expect(await preview(chat.root, credential, "anything")).toEqual(DEAD);

const deviceOf = (chat: Chat) =>
	chat.root.run((ctx) =>
		ctx.db
			.query("push_devices")
			.withIndex("by_token", (q) => q.eq("expoPushToken", tokenOf("seeker")))
			.unique()
	);
const setStatus = (
	{ root, seeker }: Chat,
	accountStatus: "active" | "deleted" | "purging" | "suspended"
) => root.run((ctx) => ctx.db.patch("users", seeker.userId, { accountStatus }));
/** Staff lift whatever stops the seeker. */
const liftAll = ({ root }: Chat) =>
	root.run(async (ctx) => {
		for (const { _id } of await ctx.db
			.query("moderation_restrictions")
			.collect()) {
			await ctx.db.patch("moderation_restrictions", _id, {
				liftedAt: Date.now(),
			});
		}
	});

beforeEach(() => {
	vi.useFakeTimers({
		now: Date.UTC(2026, 11, 29, 12),
		toFake: [...PUSH_CLOCK],
	});
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("CONVEX_SITE_URL", "https://xolace-test.convex.site");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("a preview credential", () => {
	it("is long, is told once with where to use it, and is kept only as a hash", async () => {
		const chat = await openChat();
		const issued = await issue(chat.seeker, "seeker");
		expect(issued).toEqual({
			credential: expect.stringMatching(CREDENTIAL),
			url: "https://xolace-test.convex.site",
		});
		expect(await opens(chat, issued?.credential)).toBe("preview");
		expect(JSON.stringify(await deviceOf(chat))).not.toContain(
			issued?.credential
		);
	});

	it("takes the place of the one before", async () => {
		const chat = await openChat();
		const second = await credentialOf(chat.seeker, "seeker");
		await isDead(chat);
		expect(await opens(chat, second)).toBe("preview");
	});

	it("is only for a v1 phone that is registered to whoever asks", async () => {
		const chat = await openChat();
		await phoneOf(chat.seeker, "old");
		expect(await issue(chat.seeker, "old")).toBeNull();
		expect(await issue(chat.seeker, "unknown")).toBeNull();
		expect(await issue(chat.xolacer, "seeker")).toBeNull();
		await expect(issue({ t: chat.root as never }, "seeker")).rejects.toThrow();
		// Nothing of that touched the one the phone has.
		expect(await opens(chat)).toBe("preview");
	});

	it("isn't given while chat is off, nor to someone banned", async () => {
		const chat = await openChat();
		vi.stubEnv("CHAT_V1_LIVE", "false");
		await expectCode(() => issue(chat.seeker, "seeker"), "not_live");
		vi.stubEnv("CHAT_V1_LIVE", "true");
		await stopSeeker(chat, "ban");
		await expectCode(() => issue(chat.seeker, "seeker"), "banned");
	});

	it("isn't given on a new account that is still to be checked, and opens nothing on one", async () => {
		const chat = await openChat();
		await chat.root.run((ctx) =>
			ctx.db.insert("moderation_sign_in_checks", {
				askedAt: Date.now(),
				profileId: chat.seeker.profileId,
				waitsUntil: Date.now() + HOUR,
			})
		);
		expect(await opens(chat)).toBe("fallback");
		await expectCode(() => issue(chat.seeker, "seeker"), "not_live");
	});

	it("lives on as the same phone registers again", async () => {
		const chat = await openChat();
		await phoneOf(chat.seeker, "seeker", "2.0.1");
		expect(await opens(chat)).toBe("preview");
	});

	it("lives on through a restriction, chat being switched off, and all their data being deleted", async () => {
		const chat = await openChat();
		await stopSeeker(chat, "restrict");
		expect(await opens(chat)).toBe("preview");
		const itemId = await said(chat);
		vi.stubEnv("CHAT_V1_LIVE", "false");
		expect((await preview(chat.root, chat.seekerKey, itemId)).answer).toEqual({
			result: "fallback",
		});
		vi.stubEnv("CHAT_V1_LIVE", "true");
		await chat.seeker.t.mutation(api.users.requestDataWipe, {});
		await chat.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: chat.seeker.profileId,
		});
		expect(await opens(chat)).toBe("preview");
	});
});

describe("a preview credential dies", () => {
	it("as the phone's token is removed, which signing out does", async () => {
		const chat = await openChat();
		await chat.seeker.t.mutation(api.notifications.removeToken, {
			pushToken: tokenOf("seeker"),
		});
		await isDead(chat);
	});

	it("as an old build removes all their tokens", async () => {
		const chat = await openChat();
		await chat.seeker.t.mutation(api.notifications.removeToken, {});
		await isDead(chat);
	});

	it("at once when the phone only retires, and stays dead as it registers again", async () => {
		const chat = await openChat();
		const device = await deviceOf(chat);
		// A push still on its way: the row stays until that has gone.
		await chat.root.run((ctx) =>
			pushNotifications.sendPushNotification(ctx, {
				notification: { title: "On its way" },
				userId: device?._id ?? "",
			})
		);
		await chat.seeker.t.mutation(api.notifications.removeToken, {
			pushToken: tokenOf("seeker"),
		});
		expect((await deviceOf(chat))?.retiringSince).toBeDefined();
		await isDead(chat);
		expect(await issue(chat.seeker, "seeker")).toBeNull();

		await phoneOf(chat.seeker, "seeker", "2.0.0");
		await isDead(chat);
		expect(await opens(chat, await credentialOf(chat.seeker, "seeker"))).toBe(
			"preview"
		);
	});

	it("as someone else signs in on the phone", async () => {
		const chat = await openChat();
		const other = await asNewUser(9, chat.root);
		await phoneOf(other, "seeker", "2.0.0");
		await isDead(chat);
		expect(await issue(chat.seeker, "seeker")).toBeNull();
	});

	it("as an older build registers the phone again", async () => {
		const chat = await openChat();
		await phoneOf(chat.seeker, "seeker");
		await isDead(chat);
		// Nor does the newer build bring back the one from before.
		await phoneOf(chat.seeker, "seeker", "2.0.0");
		await isDead(chat);
	});

	it.each(["deleted", "purging", "suspended"] as const)(
		"on an account that is %s",
		async (status) => {
			const chat = await openChat();
			await setStatus(chat, status);
			await isDead(chat);
		}
	);

	it("as they delete their account, and stays dead where they come back to it", async () => {
		const chat = await openChat();
		await chat.seeker.t.mutation(api.users.requestDeletion, {});
		await isDead(chat);
		await chat.seeker.t.mutation(api.users.getOrCreate, {
			authProvider: "email",
		});
		await isDead(chat);
	});

	it("with a ban, and stays dead once that is lifted", async () => {
		const chat = await openChat();
		await stopSeeker(chat, "ban");
		await isDead(chat);
		await liftAll(chat);
		await isDead(chat);
	});

	it("with a ban that is only on record, however it came to be", async () => {
		const chat = await openChat();
		await chat.root.run((ctx) =>
			ctx.db.insert("moderation_restrictions", {
				by: "staff",
				createdAt: 0,
				kind: "ban",
				profileId: chat.seeker.profileId,
			})
		);
		await isDead(chat);
	});
});
