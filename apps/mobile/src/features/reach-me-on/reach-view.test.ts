import { describe, expect, it } from "vitest";
import { push, telegram } from "@/features/reach-me-on/dev/fixtures";
import {
	orderMark,
	reachRowValue,
	sheetOrder,
	telegramCard,
} from "@/features/reach-me-on/reach-view";

describe("reachRowValue", () => {
	it("says Telegram when Telegram is linked, active and first", () => {
		expect(
			reachRowValue([
				telegram({ isFirst: true, linked: true, status: "linked" }),
				push(),
			])
		).toBe("Telegram");
	});

	it("says Notifications when Telegram is linked but not first", () => {
		expect(
			reachRowValue([
				push({ isFirst: true }),
				telegram({ linked: true, status: "linked" }),
			])
		).toBe("Notifications");
	});
});

describe("telegramCard", () => {
	it("offers to link when not linked", () => {
		expect(telegramCard(telegram())).toMatchObject({
			actions: ["link"],
			kind: "not_linked",
		});
	});

	it("offers Pause and Unlink when linked", () => {
		expect(
			telegramCard(
				telegram({ displayHandle: "sam", linked: true, status: "linked" })
			)
		).toMatchObject({ actions: ["pause", "unlink"], kind: "linked" });
	});

	it("offers Resume and Unlink when paused", () => {
		expect(
			telegramCard(
				telegram({ displayHandle: "sam", linked: true, status: "paused" })
			)
		).toMatchObject({ actions: ["resume", "unlink"], kind: "paused" });
	});

	it("keeps the link and sells Xolace+ when a linked chat needs Plus", () => {
		expect(
			telegramCard(
				telegram({
					available: false,
					linked: true,
					requiresPlus: true,
					status: "needs_plus",
				})
			)
		).toMatchObject({
			actions: ["get_plus", "unlink"],
			kind: "needs_plus",
			plusBadge: true,
		});
	});

	it("offers no Link again while switched off after a disconnect", () => {
		expect(
			telegramCard(
				telegram({
					available: false,
					revokedReason: "blocked",
					status: "disconnected",
				})
			)
		).toMatchObject({ actions: [], kind: "disconnected" });
	});

	it("treats an unlink from the app as not linked", () => {
		expect(
			telegramCard(
				telegram({ revokedReason: "user_app", status: "disconnected" })
			).kind
		).toBe("not_linked");
	});
});

describe("orderMark", () => {
	it("marks the channel routing tries first", () => {
		expect(orderMark(push({ isFirst: true }))).toBe("first");
	});

	it("offers Try this first on another usable channel", () => {
		expect(orderMark(telegram({ linked: true, status: "linked" }))).toBe(
			"try_first"
		);
		expect(orderMark(push())).toBe("try_first");
	});

	it("offers nothing on a channel that can't be used now", () => {
		expect(orderMark(telegram({ linked: true, status: "paused" }))).toBeNull();
		expect(orderMark(telegram())).toBeNull();
		expect(orderMark(push({ available: false, status: "linked" }))).toBeNull();
	});
});

describe("sheetOrder", () => {
	it("puts Telegram first whatever the routing order", () => {
		expect(
			sheetOrder([push({ isFirst: true }), telegram()]).map((e) => e.channel)
		).toEqual(["telegram", "push"]);
	});
});
