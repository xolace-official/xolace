/**
 * Failure modes: a roster that can't be read keeps Today behind the launch cover, or the roster is
 * read for someone it has nothing for.
 */
import { act } from "react";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useXolacers } from "./use-xolacers";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const server = vi.hoisted(() => ({
	age: "adult",
	client: { query: vi.fn() },
}));
vi.mock("convex/react", async () => {
	const { getFunctionName } = await import("convex/server");
	return {
		useConvex: () => server.client,
		useQuery: (query: never, args: unknown) => {
			if (args === "skip") {
				return;
			}
			return getFunctionName(query) === "chat/reads:status"
				? { live: true }
				: { status: server.age };
		},
	};
});
vi.mock("react-native", () => ({
	AppState: { addEventListener: () => ({ remove: () => undefined }) },
}));
vi.mock("@/lib/chat-v1", () => ({ CHAT_V1: true }));
vi.mock("@/lib/connection/use-connection", () => ({
	useCantReachXolace: () => false,
}));

const ASH = {
	ask: { state: "can" },
	displayName: "Ash",
	present: true,
	xolacerProfileId: "ash",
};
const open = async (wanted = true) => {
	const line = renderHook(useXolacers, wanted);
	await act(async () => undefined);
	const result = line.result();
	line.unmount();
	return result;
};

beforeEach(() => {
	server.age = "adult";
	server.client.query.mockReset();
});

it("shows who can be asked", async () => {
	server.client.query.mockResolvedValue({ askAnyone: null, xolacers: [ASH] });
	expect(await open()).toMatchObject({ settled: true, xolacers: { here: 1 } });
});

it("waits for the roster, and lets Today go without one that fails", async () => {
	server.client.query.mockReturnValue(new Promise(() => undefined));
	expect(await open()).toEqual({ settled: false, xolacers: null });
	server.client.query.mockRejectedValue(new Error("down"));
	expect(await open()).toEqual({ settled: true, xolacers: null });
});

it("never reads the roster for a minor, or late", async () => {
	expect(await open(false)).toEqual({ settled: true, xolacers: null });
	server.age = "13_17";
	expect(await open()).toEqual({ settled: true, xolacers: null });
	expect(server.client.query).not.toHaveBeenCalled();
});
