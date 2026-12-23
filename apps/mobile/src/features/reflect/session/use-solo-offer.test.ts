/**
 * The solo path's kit item (#1251). Failure modes: a tile that changes under
 * their finger once the answer lands late, one mirror's offer drawn after
 * another's, and an offer counted that was never drawn.
 */
import { act } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FIXTURE_KIT_OFFER } from "@/lib/kit-offer/fixture-kit-offer";
import { renderHook } from "@/lib/test/mount-hook";
import type { ReflectStage } from "../reflect-model";
import { useSoloOffer } from "./use-solo-offer";

// Files in a worker share loaded modules, which keep the mocks they loaded with:
// `useKitOffer` is mounted by two of them, so each starts from none and leaves none.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const server = vi.hoisted(() => ({
	answers: [] as ((offer: unknown) => void)[],
	told: vi.fn((_: unknown) => Promise.resolve(true)),
}));
vi.mock("convex/react", () => ({
	useAction: () => () =>
		new Promise((resolve) => {
			server.answers.push((kitItem) => resolve({ kitItem }));
		}),
	useMutation: () => server.told,
}));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));

interface At {
	gaveUp?: boolean;
	stage: ReflectStage;
	turnsCount?: number;
}
const mounted = (at: At) =>
	renderHook(
		({ gaveUp = false, stage, turnsCount = 1 }: At) =>
			useSoloOffer(
				{
					mirrorText: "It sounds like a lot.",
					sessionId: "s1",
					turnsCount,
				} as Parameters<typeof useSoloOffer>[0],
				stage,
				gaveUp
			),
		at
	);
const answer = (n: number, offer?: unknown) =>
	act(async () => {
		server.answers[n]?.(offer);
		await Promise.resolve();
	});

beforeEach(() => {
	server.answers = [];
	server.told.mockClear();
});

describe("useSoloOffer", () => {
	it("draws what came back while they read, and counts it only then", async () => {
		const hook = mounted({ stage: "mirror" });
		await answer(0, FIXTURE_KIT_OFFER);
		expect(server.told).not.toHaveBeenCalled();

		hook.rerender({ stage: "next" });
		expect(hook.result().offer).toEqual(FIXTURE_KIT_OFFER);
		expect(server.told).toHaveBeenCalledTimes(1);
		hook.unmount();
	});

	it.each([
		["passes on the offer", false, 2],
		["isn't passing on one they took", true, 1],
	])("swiping away from the tiles %s", async (_, taken, told) => {
		const hook = mounted({ stage: "mirror" });
		await answer(0, FIXTURE_KIT_OFFER);
		hook.rerender({ stage: "next" });
		if (taken) {
			hook.result().take();
		}
		hook.unmount();
		// Shown, then passed on.
		expect(server.told).toHaveBeenCalledTimes(told);
	});

	it("takes the offer down when the server refuses it, even as they tap it", async () => {
		server.told.mockResolvedValueOnce(false);
		const hook = mounted({ stage: "mirror" });
		await answer(0, FIXTURE_KIT_OFFER);
		hook.rerender({ stage: "next" });
		const tapped = hook.result();
		await act(async () => {
			await Promise.resolve();
		});
		expect(hook.result().offer).toBeNull();
		expect(tapped.take()).toBe(false);
		hook.unmount();
		// Still told they left, so one drawn before ends. The server doesn't hold
		// it against the item: it was refused, not ignored.
		expect(server.told).toHaveBeenCalledTimes(2);
	});

	it("leaves today's tiles alone once they're drawn", async () => {
		const hook = mounted({ stage: "mirror" });
		hook.rerender({ stage: "next" });
		await answer(0, FIXTURE_KIT_OFFER);
		hook.rerender({ stage: "next" });
		expect(hook.result().offer).toBeNull();
		expect(server.told).not.toHaveBeenCalled();
		hook.unmount();
	});

	it("asks again for a revised mirror, and drops the first one's offer", async () => {
		const hook = mounted({ stage: "mirror" });
		hook.rerender({ stage: "mirror", turnsCount: 2 });
		await answer(0, FIXTURE_KIT_OFFER);
		await answer(1);
		hook.rerender({ stage: "next", turnsCount: 2 });
		expect(hook.result().offer).toBeNull();
		hook.unmount();
	});

	it("offers nothing after Leave it here", async () => {
		const hook = mounted({ stage: "mirror" });
		await answer(0, FIXTURE_KIT_OFFER);
		hook.rerender({ gaveUp: true, stage: "next" });
		expect(hook.result().offer).toBeNull();
		expect(server.told).not.toHaveBeenCalled();
		hook.unmount();
	});
});
