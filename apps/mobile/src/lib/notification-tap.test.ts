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
	body?: string
): TapResponse {
	return { notification: { request: { content: { body, data }, identifier } } };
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
	it("leads to Connect from an accepted request that names no chat (Chat v1)", () => {
		expect(
			notificationTapPlan({ type: "chat_accepted" }, null, 1, "/today")
		).toMatchObject({ navigation: { action: "navigate", href: "/connect" } });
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
