/**
 * Reflect opened from a kept question's reminder. Failure modes: it asks a question that is
 * gone, or another account's; it asks again one they have since swapped away.
 */
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useAppStore } from "@/store/store";
import { useReminded } from "./use-reminded";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const KEPT = { expiresAt: 5_000_000_000_000, keptId: "k1", text: "What now?" };
const app = vi.hoisted(() => ({ kept: undefined as unknown }));
vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_1" }) }));
vi.mock("convex/react", () => ({
	useQuery: (_: unknown, args: unknown) =>
		args === "skip" ? undefined : app.kept,
}));
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	useQueryNow: () => 0,
}));

const pending = () => useAppStore.getState().pendingEventPrompt;
const reminded = (keptId?: string) =>
	renderHook((id: string | undefined) => useReminded(id), keptId);

beforeEach(() => {
	app.kept = undefined;
	useAppStore.setState({ pendingEventPrompt: null });
});

it("asks it once Xolace confirms it is there, yielding to their words", () => {
	const hook = reminded("k1");
	expect(pending()).toBeNull();
	app.kept = KEPT;
	hook.rerender("k1");
	expect(pending()).toEqual({
		...KEPT,
		pickedAt: expect.any(Number),
		userId: "user_1",
		yieldsToWords: true,
	});
	hook.unmount();
});

it.each([
	["is gone, or another account's", null],
	["was replaced", { ...KEPT, keptId: "k2" }],
])("leaves Reflect's own question when it %s", (_, kept) => {
	app.kept = kept;
	reminded("k1").unmount();
	expect(pending()).toBeNull();
});

it("does nothing when no reminder opened Reflect", () => {
	app.kept = KEPT;
	reminded().unmount();
	expect(pending()).toBeNull();
});

it("doesn't bring back one they swapped away", () => {
	app.kept = KEPT;
	const hook = reminded("k1");
	useAppStore.setState({ pendingEventPrompt: null });
	app.kept = null;
	hook.rerender("k1");
	app.kept = KEPT;
	hook.rerender("k1");
	expect(pending()).toBeNull();
	hook.unmount();
});
