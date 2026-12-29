/** The number on the app icon and Connect's tab, and which chat it comes from. */
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, renderTree } from "@/lib/test/mount-hook";
import { IconBadge } from "./icon-badge";
import { useChatBadge } from "./use-chat-badge";

const world = vi.hoisted(() => ({
	badge: undefined as unknown,
	banned: undefined as true | undefined,
	live: undefined as boolean | undefined,
	mounted: true,
	setBadge: vi.fn(),
	stream: 7 as number | null,
}));

vi.mock("../mounted", () => ({
	get CHAT_V1_MOUNTED() {
		return world.mounted;
	},
}));
vi.mock("convex/react", () => ({
	useQueries: (queries: object) =>
		"badge" in queries ? { badge: world.badge } : {},
	useQuery: (_: unknown, args: unknown) =>
		args === "skip" || world.live === undefined
			? undefined
			: { banned: world.banned, live: world.live },
}));
vi.mock("expo-notifications", () => ({ setBadgeCountAsync: world.setBadge }));
vi.mock("@/lib/stream-chat/use-unread-badge", () => ({
	useUnreadBadge: () => world.stream,
}));

const number = () => renderHook(useChatBadge, undefined).result();

beforeEach(() => {
	world.badge = { unread: 3 };
	world.banned = undefined;
	world.live = true;
	world.mounted = true;
	world.stream = 7;
	world.setBadge.mockReset().mockResolvedValue(true);
});

describe("the chat badge", () => {
	it("is Stream's number in a build without Chat v1, whatever the server says", () => {
		world.mounted = false;
		expect(number()).toBe(7);
	});

	it("is Stream's number while Chat v1 isn't live", () => {
		world.live = false;
		expect(number()).toBe(7);
	});

	it.each([undefined, { unread: 3 }, new Error("banned")])(
		"is none at once for someone banned, whatever was counted (%o)",
		(badge) => {
			world.banned = true;
			world.badge = badge;
			expect(number()).toBe(0);
		}
	);

	it("is Chat v1's number alone once it is live", () => {
		expect(number()).toBe(3);
	});

	it.each([
		["is still asking whether chat is live", undefined, undefined],
		["is still counting", true, undefined],
		["refuses, as at sign-out", true, new Error("Not signed in")],
	])("isn't known while the server %s", (_, live, badge) => {
		world.live = live;
		world.badge = badge;
		expect(number()).toBeNull();
	});
});

describe("the app icon", () => {
	it("follows the number, keeps it while it isn't known, and is cleared at sign-out", () => {
		const icon = renderTree(createElement(IconBadge));
		world.badge = { unread: 4 };
		icon.rerender(createElement(IconBadge));
		world.badge = undefined;
		icon.rerender(createElement(IconBadge));
		expect(world.setBadge.mock.calls).toEqual([[3], [4]]);
		world.banned = true;
		icon.rerender(createElement(IconBadge));
		expect(world.setBadge).toHaveBeenLastCalledWith(0);
		world.setBadge.mockClear();

		icon.unmount();
		expect(world.setBadge).toHaveBeenLastCalledWith(0);
	});
});
