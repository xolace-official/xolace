import { describe, expect, it, vi } from "vitest";

import {
	notificationTapPlan,
	subscribeToNotificationTaps,
	type TapResponse,
	type TapSource,
} from "./notification-tap";

function response(
	identifier: string,
	data?: Record<string, unknown>,
	date = 1
): TapResponse {
	return {
		notification: {
			date,
			request: { content: { body: "Hi", data }, identifier },
		},
	};
}

function source(launch: TapResponse | null) {
	let listener: ((r: TapResponse) => void) | null = null;
	let cached = launch;
	const src: TapSource & {
		emit: (r: TapResponse) => void;
		removed: () => boolean;
	} = {
		clear: () => {
			cached = null;
		},
		// The native cache is written for *every* response, then the event is
		// emitted (NotificationsEmitter.kt) — a fake that only seeds the launch
		// response cannot see a warm tap being replayed.
		emit: (r) => {
			cached = r;
			listener?.(r);
		},
		getLast: () => cached,
		removed: () => listener === null,
		subscribe: (fn) => {
			listener = fn;
			return {
				remove: () => {
					listener = null;
				},
			};
		},
	};
	return src;
}

describe("subscribeToNotificationTaps", () => {
	it("delivers the launch tap the listener never fires for (cold start)", () => {
		const onTap = vi.fn();
		const launch = response("n1", {
			conversationId: "c1",
			type: "chat_message",
		});

		subscribeToNotificationTaps(source(launch), onTap);

		expect(onTap).toHaveBeenCalledTimes(1);
		expect(onTap).toHaveBeenCalledWith(launch);
	});

	it("delivers the launch tap once, though the listener may hear of it too", () => {
		const onTap = vi.fn();
		const launch = response("r1", { requestId: "r1", type: "chat_request" });
		const src = source(launch);
		subscribeToNotificationTaps(src, onTap);
		src.emit(launch);
		expect(onTap).toHaveBeenCalledOnce();
	});

	it("delivers a later one that has the launch tap's identifier, as when someone asks again", () => {
		const onTap = vi.fn();
		const data = { requestId: "r1", type: "chat_request" };
		const src = source(response("r1", data, 1));
		subscribeToNotificationTaps(src, onTap);
		const again = response("r1", data, 2);
		src.emit(again);
		expect(onTap).toHaveBeenCalledTimes(2);
		expect(onTap).toHaveBeenLastCalledWith(again);
	});

	it("delivers a tap that arrives while the app is running (warm)", () => {
		const onTap = vi.fn();
		const src = source(null);
		subscribeToNotificationTaps(src, onTap);

		const tap = response("n2", { conversationId: "c2", type: "chat_message" });
		src.emit(tap);

		expect(onTap).toHaveBeenCalledTimes(1);
		expect(onTap).toHaveBeenCalledWith(tap);
	});
});

describe("notificationTapPlan", () => {
	const thread = {
		params: { conversationId: "c1" },
		pathname: "/chat/[conversationId]",
	};
	const connect = (view: string) => ({
		params: { t: "7", view },
		pathname: "/connect",
	});
	const WAITS: Record<string, string> = {
		chat_accepted: "answer",
		chat_declined: "answer",
		chat_expired: "news",
		chat_request: "request",
	};
	it.each<[string, Record<string, unknown>, unknown]>([
		// Chat v1's.
		["a message", { conversationId: "c1", type: "chat_message" }, thread],
		[
			"an announcement",
			{ conversationId: "c1", type: "chat_announcement" },
			thread,
		],
		[
			"a chat picked back up",
			{ conversationId: "c1", type: "chat_picked_back_up" },
			thread,
		],
		[
			"a yes",
			{ conversationId: "c1", requestId: "r1", type: "chat_accepted" },
			thread,
		],
		[
			"a request",
			{ requestId: "r1", type: "chat_request" },
			{ params: { requestId: "r1" }, pathname: "/chat/request/[requestId]" },
		],
		...["chat_declined", "chat_expired"].map(
			(type): [string, Record<string, unknown>, unknown] => [
				type,
				{ requestId: "r1", type },
				{ params: { requests: "7" }, pathname: "/connect" },
			]
		),
		// Those of builds from before, which name the request as the conversation.
		[
			"an old request",
			{ conversationId: "c1", type: "chat_request" },
			connect("chats"),
		],
		[
			"an old no",
			{ conversationId: "c1", type: "chat_declined" },
			connect("xolacers"),
		],
		["an old yes", { conversationId: "c1", type: "chat_accepted" }, thread],
		["an old yes that names no chat", { type: "chat_accepted" }, "/connect"],
		[
			"the old channel",
			{ conversationId: "", type: "xolace_message" },
			{ params: {}, pathname: "/xolace-channel" },
		],
	])("leads from %s to where it is", (_, data, href) => {
		// Back down to Connect: another copy of the tabs would open over a sheet.
		const isConnect = JSON.stringify(href).includes('"/connect"');
		for (const pathname of ["/today", "/connect", "/xolacers/p1"]) {
			expect(notificationTapPlan(data, "Hi", 7, pathname)).toEqual({
				navigation: { action: isConnect ? "dismissTo" : "navigate", href },
			});
		}
		// What they are in the middle of stays beneath a screen that has Back. The chats have none.
		for (const pathname of ["/voice-vent", "/talk", "/crisis-resources"]) {
			expect(notificationTapPlan(data, "Hi", 7, pathname)).toEqual(
				isConnect
					? { waits: WAITS[String(data.type)] }
					: { navigation: { action: "navigate", href } }
			);
		}
	});

	it("goes nowhere for a message that names no chat, or a number for the icon", () => {
		for (const type of ["chat_message", "badge"]) {
			expect(notificationTapPlan({ type }, null, 7, "/today")).toEqual({});
		}
	});

	it("leaves a held screen alone: a home tap there goes nowhere and keeps its banner", () => {
		for (const pathname of [
			"/voice-vent",
			"/talk",
			"/crisis-resources",
			"/reflect",
			"/chat/c1",
			"/xolace-channel",
		]) {
			expect(
				notificationTapPlan(
					{ logId: "l1", type: "gentle_return" },
					"Still here",
					1,
					pathname
				)
			).toEqual({
				banner: { content: "Still here", notificationId: "l1" },
				logId: "l1",
			});
		}
	});
});
