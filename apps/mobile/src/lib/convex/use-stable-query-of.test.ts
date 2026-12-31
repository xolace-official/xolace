/**
 * Failure modes: a card blinks as its query's hour turns; one account sees the answer
 * given for another.
 */
import { expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useStableQueryOf } from "./use-stable-query-of";

const server = vi.hoisted(() => ({ answer: undefined as unknown }));
vi.mock("convex/react", () => ({ useQuery: () => server.answer }));

it("keeps the last answer while a new one loads, but only for the same owner", () => {
	server.answer = "theirs";
	const hook = renderHook(
		(owner: string) => useStableQueryOf(owner, {} as never, {} as never),
		"user_1" as string
	);
	server.answer = undefined;
	hook.rerender("user_1");
	expect(hook.result()).toBe("theirs");
	hook.rerender("user_2");
	expect(hook.result()).toBeUndefined();
	hook.rerender("user_1");
	expect(hook.result()).toBeUndefined();
	server.answer = null;
	hook.rerender("user_1");
	expect(hook.result()).toBeNull();
	hook.unmount();
});
