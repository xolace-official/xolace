import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import { type Ask, captionOf, footerOf, offline, type Page } from "./ask-model";

const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 10, 12).getTime();
const TOMORROW = new Date(2026, 11, 11, 9, 10).getTime();
const at = (time: number) =>
	new Date(time).toLocaleTimeString(undefined, {
		hour: "numeric",
		minute: "2-digit",
	});

const RIVER = {
	ask: { state: "can" },
	available: true,
	bio: "I listen.",
	canRate: false,
	conversation: null,
	displayName: "River",
	isSelf: false,
	present: true,
	ratingCount: 0,
	specialties: [],
	xolacerProfileId: "river" as Id<"emotional_profiles">,
	xolacerSince: NOW,
};
const CHAT = "chat" as Id<"chat_conversations">;
const RESTING: Partial<Page> = {
	conversation: {
		id: "pair" as Id<"xolacer_conversations">,
		status: "resting",
	} as Page["conversation"],
	conversationId: CHAT,
};
const PICK_UP = {
	conversationId: CHAT,
	kind: "chat",
	note: "Your chat is resting. You can pick it back up.",
};
const asked = (ask: Ask, page: Partial<Page> = {}, minor = false) =>
	footerOf({ ...RIVER, ask, ...page } as Page, { minor, now: NOW });

describe("what a Xolacer's page offers", () => {
	it("asks, and asks again once a request ran out", () => {
		expect(asked({ state: "can" })).toEqual({
			kind: "ask",
			label: "Ask to talk",
		});
		expect(asked({ state: "expired" })).toMatchObject({
			kind: "ask",
			label: "Ask again",
		});
	});

	it("opens a chat they have, also one that rests, which needs no asking", () => {
		expect(
			asked({ state: "accepted" }, { conversationId: CHAT })
		).toMatchObject({ conversationId: CHAT, kind: "chat" });
		expect(asked({ state: "can" }, RESTING)).toEqual(PICK_UP);
	});

	it("still opens one that rests when they can't ask anyone new", () => {
		expect(asked({ max: 2, state: "pending_limit" }, RESTING)).toEqual(PICK_UP);
	});

	it("doesn't say someone under 18 can pick theirs back up, which they can't", () => {
		expect(asked({ state: "can" }, RESTING, true)).toEqual({
			conversationId: CHAT,
			kind: "chat",
		});
	});

	it.each<Ask>([
		{ max: 3, state: "seeker_limit" },
		{ state: "cooldown", until: TOMORROW },
		{ state: "not_taking" },
		{ state: "restricted" },
	])(
		"still opens one that can't be picked up now, which says why: %j",
		(ask) => {
			expect(asked(ask, RESTING)).toEqual({
				conversationId: CHAT,
				kind: "chat",
			});
		}
	);

	it.each([
		[47 * HOUR + 59 * 60_000, "Request sent · 47h left"],
		[12 * 60_000, "Request sent · 12 min left"],
		[30_000, "Request sent · less than a minute left"],
	])("says how long a request has left: %i ms", (left, text) => {
		expect(
			asked({ requestExpiresAt: NOW + left, state: "requested" })
		).toMatchObject({ kind: "sent", text });
	});

	it.each<[Ask, string, string | undefined]>([
		[{ max: 3, state: "seeker_limit" }, "You've got 3 chats going", "chats"],
		[
			{ max: 2, state: "pending_limit" },
			"You're waiting on 2 Xolacers",
			"requests",
		],
		[{ state: "restricted" }, "You can't ask for a chat right now", undefined],
		[{ state: "banned" }, "You can't ask for a chat", undefined],
		[{ state: "cooldown", until: TOMORROW }, "Not right now", "others"],
		[{ state: "left" }, "You can't ask River again", "others"],
		[{ state: "not_taking" }, "Not taking new chats", "others"],
	])(
		"refuses before the tap, with what to do instead: %j",
		(ask, title, way) => {
			const footer = asked(ask);
			expect(footer).toMatchObject({ kind: "refused", title });
			expect(footer.kind === "refused" && footer.way).toBe(way);
		}
	);

	it("says when a Xolacer who said not now can be asked again", () => {
		const tomorrow = asked({ state: "cooldown", until: TOMORROW });
		expect(tomorrow).toMatchObject({
			body: expect.stringContaining(`tomorrow at ${at(TOMORROW)}`),
		});
		const today = NOW + 2 * HOUR;
		expect(captionOf({ state: "cooldown", until: today }, NOW)).toEqual({
			text: `You can ask again today at ${at(today)}`,
		});
	});

	it("refuses someone under 18, but never hides a chat they have", () => {
		expect(asked({ state: "can" }, {}, true)).toMatchObject({
			body: "Chats with Xolacers are for adults, 18 and over.",
			kind: "refused",
		});
		expect(
			asked({ state: "accepted" }, { conversationId: CHAT }, true)
		).toMatchObject({ kind: "chat" });
	});
});

describe("while Xolace can't be reached", () => {
	it("shows no refusal and no time that may be out of date", () => {
		expect(offline(asked({ state: "cooldown", until: TOMORROW }))).toEqual({
			kind: "ask",
			label: "Ask to talk",
		});
		expect(
			offline(asked({ requestExpiresAt: NOW + HOUR, state: "requested" }))
		).toEqual({ kind: "sent", text: "Request sent" });
	});

	it("still opens a chat they have", () => {
		expect(
			offline(asked({ state: "accepted" }, { conversationId: CHAT }))
		).toMatchObject({ conversationId: CHAT, kind: "chat" });
	});
});

it("leaves what stops them asking anyone off each card, which the top of the roster says", () => {
	for (const state of [
		"seeker_limit",
		"pending_limit",
		"restricted",
		"banned",
	] as const) {
		expect(captionOf({ max: 3, state }, NOW)).toBeUndefined();
	}
});
