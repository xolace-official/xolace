// @vitest-environment edge-runtime
import { describe, expect, it, vi } from "vitest";
import { aggregatesMock, revenuecatMock } from "../../test/mocks.helpers";
import { STRANGER_REPLY } from "./copy";
import {
	backend,
	configure,
	DAY,
	events,
	forgetCalls,
	HOUR,
	messageUpdate,
	post,
	processSoon,
	STRANGER_CHAT,
	sent,
	stubTelegramEachTest,
} from "./telegram.helpers";

vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../revenuecat", () => revenuecatMock());
const written = vi.hoisted(() => ({ count: 0 }));
vi.mock("../../ai/telegram/reply", () => ({
	writeReply: () => {
		written.count += 1;
		return Promise.resolve("Thanks for writing.\nWhat's on your mind?");
	},
}));

stubTelegramEachTest();

describe("strangers", () => {
	it("get one fixed reply per chat per 24 h, and no text is kept", async () => {
		const t = backend();
		const secret = await configure(t);
		forgetCalls();

		for (const text of ["hi", "anyone there?", "hello"]) {
			await post(t, messageUpdate(STRANGER_CHAT, text), secret);
		}
		await post(t, messageUpdate(STRANGER_CHAT + 1), secret);
		await processSoon(t);

		const replies = sent("sendMessage");
		expect(replies.map((c) => c.params.chat_id)).toEqual([
			String(STRANGER_CHAT),
			String(STRANGER_CHAT + 1),
		]);
		expect(replies[0]?.params).toMatchObject({
			protect_content: true,
			text: STRANGER_REPLY,
		});
		const stored = await events(t);
		expect(stored.every((e) => e.status !== "received")).toBe(true);
		expect(JSON.stringify(stored.map((e) => e.payload))).not.toContain(
			"anyone there?"
		);

		vi.advanceTimersByTime(DAY + HOUR);
		await post(t, messageUpdate(STRANGER_CHAT, "back again"), secret);
		await processSoon(t);
		expect(sent("sendMessage")).toHaveLength(3);
	});

	it("get no reply in a group chat", async () => {
		const t = backend();
		const secret = await configure(t);
		forgetCalls();
		const update = messageUpdate();
		update.message.chat.type = "group";

		await post(t, update, secret);
		await processSoon(t);

		expect(sent("sendMessage")).toHaveLength(0);
	});
});
