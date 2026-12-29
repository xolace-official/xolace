// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { stopped } from "../test/asking.helpers";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, rateLimiterMock } from "../test/mocks.helpers";
import {
	PUSH_CLOCK,
	phoneOf,
	registerPushes,
	runPushes,
	takePushes,
} from "../test/push.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../lib/rateLimits", () => rateLimiterMock());
vi.mock("@convex-dev/workpool", async (original) =>
	(await import("../test/push.helpers")).workpoolMock(original as never)
);

type Root = SeededUser["root"];
type Draft = Partial<(typeof api.admin.announcements.publish)["_args"]>;

const TEXT = "The tent opens at six.\nBring a mug.";
const CUT = /^a{148}.*…$/u;
let keys = 0;
/** Staff publish one and leave its notification on, but for what is given here. */
async function publish(root: Root, draft: Draft = {}) {
	keys += 1;
	const { itemId } = await asAdmin(9, root).mutation(
		api.admin.announcements.publish,
		{ clientId: `key-${keys}`, push: true, text: TEXT, ...draft }
	);
	return itemId;
}

/** Someone with a phone of each kind, called `n` and `n-old`. */
async function camper(n: number, root?: Root) {
	const who = await asNewUser(n, root);
	if (!root) {
		registerPushes(who.root);
	}
	await phoneOf(who, `${n}`, "2.0.0");
	await phoneOf(who, `${n}-old`);
	// Whatever comes next, they were here before it.
	vi.setSystemTime(Date.now() + 1000);
	return who;
}

const conversationOf = (root: Root) =>
	root.run(async (ctx) => {
		const [one] = await ctx.db.query("chat_announcements").collect();
		if (!one) {
			throw new Error("Nothing was announced");
		}
		return one.conversationId;
	});

/** No screen mutes the announcements yet (#1322): this is what one would leave. */
const mute = async ({ profileId, root }: SeededUser) => {
	const conversationId = await conversationOf(root);
	await root.run((ctx) =>
		ctx.db.insert("chat_states", {
			conversationId,
			mute: {},
			profileId,
			readOrdinal: 0,
			readSeq: 0,
		})
	);
};

const pushesTo = async (root: Root, phone: string) => {
	await runPushes(root);
	return await takePushes(root, phone);
};

beforeEach(() => {
	vi.useFakeTimers({
		now: Date.UTC(2026, 11, 29, 12),
		toFake: [...PUSH_CLOCK],
	});
	vi.stubEnv("CHAT_V1_LIVE", "true");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

describe("the push of an announcement", () => {
	it("goes to everyone's builds with Chat v1, says what it says, and offers no Reply", async () => {
		const first = await camper(1);
		const { root } = first;
		await camper(2, root);
		const itemId = await publish(root);
		await runPushes(root);
		const conversationId = await conversationOf(root);
		for (const phone of ["1", "2"]) {
			expect(await takePushes(root, phone)).toEqual([
				{
					badge: 1,
					body: "The tent opens at six. Bring a mug.",
					channelId: "chat_message",
					collapseId: itemId,
					data: {
						conversationId,
						itemId,
						ordinal: 1,
						type: "chat_announcement",
					},
					priority: "high",
					sound: "message.wav",
					tag: itemId,
					title: "Xolace",
				},
			]);
			expect(await takePushes(root, `${phone}-old`)).toEqual([]);
		}
	});

	it("says its title if it has one, no more than fits, and nothing of it to who wants no message", async () => {
		const who = await camper(1);
		await publish(who.root, { title: "Tonight" });
		expect(await pushesTo(who.root, "1")).toMatchObject([{ body: "Tonight" }]);

		await publish(who.root, { text: `${"a".repeat(148)}👩‍🚀 and more` });
		const [long] = await pushesTo(who.root, "1");
		expect([...(long?.body ?? "")].length).toBeLessThanOrEqual(150);
		expect(long?.body).toMatch(CUT);

		await who.t.mutation(api.preferences.update, {
			notificationChatPreviews: "none",
		});
		await publish(who.root, { title: "Tonight" });
		expect(await pushesTo(who.root, "1")).toMatchObject([
			{ body: "Posted a new announcement", title: "Xolace" },
		]);
	});

	it.each([
		["staff turned it off", { push: false }],
		["the staff page is from before this", { push: undefined }],
	])("doesn't go out when %s", async (_, draft) => {
		const { root } = await camper(1);
		await publish(root, draft);
		expect(await runPushes(root)).toBe(0);
	});

	it("doesn't go out with Chat v1 off, nor once it is on", async () => {
		const { root } = await camper(1);
		vi.stubEnv("CHAT_V1_LIVE", "false");
		expect(
			await asAdmin(9, root).query(api.admin.announcements.canPush, {})
		).toBe(false);
		await publish(root);
		vi.stubEnv("CHAT_V1_LIVE", "true");
		expect(await runPushes(root)).toBe(0);
		expect(
			await asAdmin(9, root).query(api.admin.announcements.canPush, {})
		).toBe(true);
	});

	it("goes out once, when it is published twice and when its jobs run again", async () => {
		const { profileId, root } = await camper(1);
		const itemId = await publish(root, { clientId: "same" });
		await publish(root, { clientId: "same" });
		expect(await pushesTo(root, "1")).toHaveLength(1);
		await root.mutation(internal.chat.announcementPush.fanOut, { itemId });
		await root.mutation(internal.chat.announcementPush.toPerson, {
			itemId,
			profileId,
		});
		expect(await pushesTo(root, "1")).toEqual([]);
	});

	it("only moves the number for someone who muted them", async () => {
		const who = await camper(1);
		await publish(who.root, { push: false });
		await mute(who);
		await publish(who.root);
		expect(await pushesTo(who.root, "1")).toEqual([
			{ badge: 2, data: { type: "badge" } },
		]);
	});

	const edit = async (root: Root, itemId: Id<"chat_items">, text: string) => {
		const staff = asAdmin(9, root);
		const now = await staff.query(api.admin.announcements.get, { itemId });
		await staff.mutation(api.admin.announcements.edit, {
			expectedVersion: now?.version ?? 0,
			itemId,
			text,
		});
	};
	const remove = (root: Root, itemId: Id<"chat_items">) =>
		asAdmin(9, root).mutation(api.admin.announcements.remove, { itemId });

	it("says what it was edited to meanwhile, stops once it is deleted, and neither of those tells anyone", async () => {
		const { root } = await camper(1);
		const edited = await publish(root);
		await edit(root, edited, "It opens at seven.");
		expect(await pushesTo(root, "1")).toMatchObject([
			{ body: "It opens at seven." },
		]);
		await edit(root, edited, "It opens at eight.");
		await remove(root, edited);
		expect(await runPushes(root)).toBe(0);

		await remove(root, await publish(root));
		// It looks for nobody.
		expect(await runPushes(root)).toBe(1);
	});

	it("leaves out who read it, was banned or turned chat off, and who joined after it", async () => {
		const reader = await camper(1);
		const { root } = reader;
		const banned = await camper(2, root);
		const off = await camper(3, root);
		await camper(4, root);
		await off.t.mutation(api.preferences.update, {
			notifications: {
				chat: false,
				enabled: true,
				gentleReturn: true,
				milestone: true,
				patternNudge: true,
			},
		});
		const itemId = await publish(root);
		await reader.t.mutation(api.chat.reads.markRead, {
			conversationId: await conversationOf(root),
			throughItemId: itemId,
		});
		await stopped(banned);
		vi.setSystemTime(Date.now() + 1000);
		await camper(5, root);
		await runPushes(root);
		const told: string[] = [];
		for (const phone of ["1", "2", "3", "4", "5"]) {
			if ((await takePushes(root, phone)).length > 0) {
				told.push(phone);
			}
		}
		expect(told).toEqual(["4"]);
	});

	it("comes to everyone when there are more phones than one call reads", async () => {
		const first = await camper(1);
		const { root } = first;
		const last = await asNewUser(2, root);
		vi.setSystemTime(Date.now() + 1000);
		await root.run(async (ctx) => {
			for (let n = 0; n < 250; n += 1) {
				await ctx.db.insert("push_devices", {
					emotionalProfileId: first.profileId,
					expoPushToken: `old-${n}`,
					lastRegisteredAt: 0,
				});
			}
		});
		await phoneOf(last, "2", "2.0.0");
		await publish(root);
		expect(await pushesTo(root, "2")).toHaveLength(1);
		// Nor is someone left out whose new phone comes after all their old ones.
		expect(await takePushes(root, "1")).toHaveLength(1);
	});
});
