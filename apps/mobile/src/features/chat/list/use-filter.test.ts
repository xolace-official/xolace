import { act } from "react";
import { expect, it } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useFilter } from "./use-filter";

it("goes back to all chats once the last request is gone, and stays there", () => {
	const list = renderHook(useFilter, 2 as number);
	const shown = () => list.result()[0];
	act(() => list.result()[1]("requests"));
	list.rerender(1);
	expect(shown()).toBe("requests");
	list.rerender(0);
	expect(shown()).toBe("all");
	list.rerender(1);
	expect(shown()).toBe("all");
});

it("goes back to all of them each time they come for the requests they sent", () => {
	const list = renderHook(
		(came?: string) => useFilter(1, came),
		undefined as string | undefined
	);
	const shown = () => list.result()[0];
	for (const came of ["1", "2"]) {
		act(() => list.result()[1]("requests"));
		expect(shown()).toBe("requests");
		list.rerender(came);
		expect(shown()).toBe("all");
	}
});
