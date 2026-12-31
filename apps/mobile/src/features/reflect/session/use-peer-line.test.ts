/**
 * Someone's words on "You're not alone" (#1396). Failure modes: a line that loads late moves
 * the tile under their finger; one the server takes back stays; one session's line is still
 * there in the next.
 */
import type { Id } from "@xolace/backend/dataModel";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { type RenderedHook, renderHook } from "@/lib/test/mount-hook";
import type { ReflectStage } from "../reflect-model";
import { usePeerLine } from "./use-peer-line";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const app = vi.hoisted(() => ({
	answer: undefined as unknown,
	capture: vi.fn(),
}));
vi.mock("convex/react", () => ({
	useQuery: (_: never, args: unknown) =>
		args === "skip" ? undefined : app.answer,
}));
vi.mock("posthog-react-native", () => {
	const posthog = { capture: app.capture };
	return { usePostHog: () => posthog };
});
vi.mock("@/lib/convex/use-query-now", () => ({
	HOUR_MS: 3_600_000,
	useQueryNow: () => 0,
}));

const LINE = { id: "r1", text: "Tired of being the strong one." };
let session = "s1";
let hook: RenderedHook<ReflectStage, ReturnType<typeof usePeerLine>>;
const at = (stage: ReflectStage, answer: unknown) => {
	app.answer = answer;
	hook.rerender(stage);
	return hook.result();
};

beforeEach(() => {
	session = "s1";
	app.answer = undefined;
	app.capture.mockClear();
	hook = renderHook(
		(stage: ReflectStage) => usePeerLine(session as Id<"sessions">, stage),
		"mirror" as ReflectStage
	);
});
afterEach(() => hook.unmount());

it("shows the line that was there as the tiles were drawn, and counts it once, without a word of it", () => {
	at("mirror", LINE);
	expect(at("next", LINE)).toEqual(LINE);
	expect(at("next", { ...LINE })).toEqual(LINE);
	expect(app.capture.mock.calls).toEqual([["peer_line_shown"]]);
});

it("never shows one that came after them", () => {
	at("mirror", undefined);
	expect(at("next", undefined)).toBeNull();
	expect(at("next", LINE)).toBeNull();
	expect(app.capture).not.toHaveBeenCalled();
});

it("drops one the server takes back, for good, and keeps it through a lost connection", () => {
	at("mirror", LINE);
	at("next", LINE);
	expect(at("next", undefined)).toEqual(LINE);
	expect(at("next", null)).toBeNull();
	expect(at("next", LINE)).toBeNull();
});

it("never carries one over to another session that takes this one's place", () => {
	at("mirror", LINE);
	expect(at("next", LINE)).toEqual(LINE);
	session = "s2";
	expect(at("next", undefined)).toBeNull();
	expect(at("next", LINE)).toBeNull();
});

it("asks again after another mirror", () => {
	at("mirror", LINE);
	at("next", LINE);
	expect(at("wait", LINE)).toBeNull();
	at("mirror", null);
	expect(at("next", null)).toBeNull();
});
