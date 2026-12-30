// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	asNewUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

const NOT_AUTHENTICATED_EITHER_CASE = /not_authenticated|Not authenticated/;
const NOT_AUTHENTICATED = /Not authenticated/;

vi.mock("../lib/aggregates", () => aggregatesMock());
// Account deletion's push teardown: the component isn't registered in tests.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

const NOW = Date.UTC(2026, 5, 10, 12);
const TODAY = "2026-06-10";
const PROMPT = "What have you been carrying that nobody asks about?";

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
});

afterEach(() => {
	vi.useRealTimers();
});

interface EventFields {
	endDate?: string;
	priority?: number;
	sessionPrompt?: string | null;
	slug?: string;
	startDate?: string;
}

function addEvent(
	user: SeededUser,
	fields: EventFields = {}
): Promise<Id<"monthlyEvents">> {
	const { sessionPrompt = PROMPT, ...rest } = fields;
	return user.root.run((ctx) =>
		ctx.db.insert("monthlyEvents", {
			body: "The weight we don't say out loud.",
			endDate: "2026-06-30",
			priority: 1,
			slug: "june-2026",
			startDate: "2026-06-01",
			title: "This month",
			...rest,
			...(sessionPrompt === null ? {} : { sessionPrompt }),
		})
	);
}

const waiting = (user: SeededUser, today = TODAY) =>
	user.t.query(api.monthlyEvents.prompt.getWaiting, { today });

const carried = (user: SeededUser) =>
	user.t.query(api.monthlyEvents.prompt.getCarried, {});

const choose = (
	user: SeededUser,
	eventId: Id<"monthlyEvents">,
	choice: "read" | "passed" | "written"
) => user.t.mutation(api.monthlyEvents.prompt.choose, { choice, eventId });

const stateRows = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("monthly_event_states")
			.withIndex("by_emotionalProfileId_and_eventId", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

describe("auth", () => {
	it("needs a signed-in user for every call", async () => {
		const user = await asNewUser();
		const eventId = await addEvent(user);
		const anon = user.root;
		await expect(
			anon.query(api.monthlyEvents.prompt.getWaiting, { today: TODAY })
		).rejects.toThrow(NOT_AUTHENTICATED_EITHER_CASE);
		await expect(
			anon.query(api.monthlyEvents.prompt.getCarried, {})
		).rejects.toThrow(NOT_AUTHENTICATED);
		await expect(
			anon.mutation(api.monthlyEvents.prompt.choose, {
				choice: "read",
				eventId,
			})
		).rejects.toThrow(NOT_AUTHENTICATED);
		await expect(
			anon.mutation(api.monthlyEvents.prompt.clearCarried, { eventId })
		).rejects.toThrow(NOT_AUTHENTICATED);
	});

	it("keeps one user's choice from another", async () => {
		const ama = await asNewUser(1);
		const kofi = await asNewUser(2, ama.root);
		const eventId = await addEvent(ama);
		await choose(ama, eventId, "read");
		expect(await waiting(kofi)).not.toBeNull();
		expect(await carried(kofi)).toBeNull();
		await choose(kofi, eventId, "passed");
		expect(await carried(ama)).toMatchObject({ choice: "read", eventId });
		await kofi.t.mutation(api.monthlyEvents.prompt.clearCarried, { eventId });
		expect(await carried(ama)).not.toBeNull();
	});

	it("keeps their card when the account before set its own aside offline", async () => {
		const user = await asNewUser();
		const eventId = await addEvent(user);
		await choose(user, eventId, "written");
		const sentAs = (n: number) =>
			user.t.mutation(api.monthlyEvents.prompt.clearCarried, {
				clerkUserId: makeIdentity(n).subject,
				eventId,
			});
		await sentAs(2);
		expect(await carried(user)).not.toBeNull();
		await sentAs(1);
		expect(await carried(user)).toBeNull();
	});
});

describe("a carried prompt they set aside", () => {
	it("leaves Today's card and the greeting, and next month's still comes", async () => {
		const user = await asNewUser();
		const eventId = await addEvent(user);
		await choose(user, eventId, "written");
		await user.t.mutation(api.monthlyEvents.prompt.clearCarried, { eventId });
		expect(await carried(user)).toBeNull();
		expect(await waiting(user)).toBeNull();
		const next = await addEvent(user, {
			endDate: "2026-07-31",
			slug: "july-2026",
			startDate: "2026-07-01",
		});
		vi.setSystemTime(Date.UTC(2026, 6, 2, 12));
		expect((await waiting(user, "2026-07-02"))?._id).toBe(next);
		await choose(user, next, "read");
		expect(await carried(user)).toMatchObject({ eventId: next });
	});
});

describe("erasure", () => {
	it("a data wipe drops the user's choices", async () => {
		const user = await asNewUser();
		const eventId = await addEvent(user);
		await choose(user, eventId, "read");
		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		expect(await stateRows(user)).toEqual([]);
		expect((await waiting(user))?._id).toBe(eventId);
	});

	it("account deletion drops them, through the real purge", async () => {
		const user = await asNewUser();
		const eventId = await addEvent(user);
		await choose(user, eventId, "read");
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);
		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await stateRows(user)).toEqual([]);
	});
});
