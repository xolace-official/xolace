/** Chat's notifications on the phone's lock screen and tray (#1322). */
import { beforeEach, describe, expect, it } from "vitest";
import {
	setActiveNotificationConversation,
	suppressedInForeground,
} from "@/lib/notification-suppression";
import { launch, ME, phone, SOMEONE_ELSE, server, settle } from "./dev/phone";

const message = (conversationId: string, ordinal: number) => ({
	conversationId,
	ordinal,
	type: "chat_message",
});
const left = () => Object.keys(phone.tray).sort();

beforeEach(() => {
	phone.tray = {
		ash1: message("ash", 1),
		letter: { type: "letter_for_you" },
		river2: message("river", 2),
		river3: message("river", 3),
		riverPickedUp: { conversationId: "river", type: "chat_picked_back_up" },
	};
	// Nothing there is read yet.
	server.unread = { ash: 1, river: 2 };
	server.marked = [];
});

describe("a chat's notifications", () => {
	it("go when they have the chat in front of them, and no others do", async () => {
		await (await launch(ME)).open("river");
		await settle();
		expect(left()).toEqual(["ash1", "letter"]);
	});

	it.each<[string, () => void, { covered?: boolean }]>([
		[
			"under the app lock",
			() => {
				phone.locked = true;
			},
			{},
		],
		["under the launch cover", () => undefined, { covered: true }],
		[
			"under another screen",
			() => {
				phone.covered = true;
			},
			{},
		],
	])("stay while the chat is %s", async (_, covers, how) => {
		covers();
		const app = await launch(ME);
		const all = left();
		await app.open("river", how);
		await settle();
		expect(left()).toEqual(all);
	});

	it("go once they were read on another phone, but not one that came after", async () => {
		const app = await launch(ME);
		server.unread = { ash: 1 };
		await app.update();
		await settle();
		// The chat has two messages as this phone last heard: the third is news.
		expect(left()).toEqual(["ash1", "letter", "river3", "riverPickedUp"]);
	});

	it("go when they come back to the chat, with what came meanwhile", async () => {
		const app = await launch(ME);
		await app.open("river");
		await app.putInFront(false);
		phone.tray.river4 = message("river", 4);
		await app.putInFront(true);
		expect(left()).toEqual(["ash1", "letter"]);
	});

	it("go once read elsewhere only as Xolace is opened", async () => {
		const app = await launch(ME);
		const all = left();
		await app.putInFront(false);
		server.unread = { ash: 1 };
		await app.update();
		await settle();
		expect(left()).toEqual(all);
		await app.putInFront(true);
		expect(left()).toEqual(["ash1", "letter", "river3", "riverPickedUp"]);
	});

	it("stay when the chat ended before they read them: it has no count, only a dot", async () => {
		const app = await launch(ME);
		const all = left();
		server.unread = { ash: 1 };
		server.marked = ["river"];
		await app.update();
		await settle();
		expect(left()).toEqual(all);
	});

	it("go once chat is switched off, for none can be opened", async () => {
		const app = await launch(ME);
		server.live = false;
		await app.update();
		await settle();
		expect(left()).toEqual(["letter"]);
	});

	it("go with the chats, as someone signs out or Xolace takes chat from them", async () => {
		const app = await launch(ME);
		await app.signedInAs(null);
		expect(left()).toEqual(["letter"]);

		phone.tray = { ...phone.tray, ash1: message("ash", 1) };
		const again = await launch(SOMEONE_ELSE);
		server.banned = true;
		await again.update();
		await settle();
		expect(left()).toEqual(["letter"]);
	});
});

it("shows none over Xolace for its own open chat, nor for a number alone", () => {
	setActiveNotificationConversation("river");
	expect(suppressedInForeground(message("river", 4))).toBe(true);
	expect(suppressedInForeground(message("ash", 2))).toBe(false);
	expect(suppressedInForeground({ type: "badge" })).toBe(true);
	expect(suppressedInForeground({ type: "chat_request" })).toBe(false);
});
