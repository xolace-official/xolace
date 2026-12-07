import { describe, expect, it } from "vitest";
import {
	type BadgeEvent,
	badgeFromEvents,
} from "@/lib/stream-chat/unread-badge";

const fold = (events: BadgeEvent[], start = 0) =>
	events.reduce(badgeFromEvents, start);

describe("badgeFromEvents", () => {
	it("takes the handshake total from the first health.check", () => {
		expect(
			fold([{ me: { total_unread_count: 4 }, type: "health.check" }])
		).toBe(4);
	});

	it("a new message in a channel this client is not watching moves the total", () => {
		expect(
			fold([
				{ me: { total_unread_count: 1 }, type: "health.check" },
				{ total_unread_count: 2, type: "notification.message_new" },
			])
		).toBe(2);
	});

	it("reading the last unread conversation lands on zero", () => {
		expect(
			fold([
				{ me: { total_unread_count: 1 }, type: "health.check" },
				{
					total_unread_count: 0,
					type: "notification.mark_read",
					unread_channels: 0,
				},
			])
		).toBe(0);
	});

	it("a redelivered event is idempotent — totals are absolute, not deltas", () => {
		const event: BadgeEvent = {
			total_unread_count: 3,
			type: "notification.message_new",
		};
		expect(fold([event, event], 2)).toBe(3);
	});
});
