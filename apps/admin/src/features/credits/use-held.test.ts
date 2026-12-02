import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useHeld } from "./use-held";

interface Props {
	key: string;
	value: string | null | undefined;
}
const held = ({ key, value }: Props) => useHeld(value, key);

describe("useHeld", () => {
	it("keeps the last result while the same key reloads, so the page doesn't blank each minute", () => {
		const { result, rerender } = renderHook<string | null | undefined, Props>(
			held,
			{ initialProps: { key: "user_a", value: undefined } }
		);
		expect(result.current).toBeUndefined();

		rerender({ key: "user_a", value: "a at 9:41" });
		expect(result.current).toBe("a at 9:41");

		rerender({ key: "user_a", value: undefined });
		expect(result.current).toBe("a at 9:41");

		rerender({ key: "user_a", value: "a at 9:42" });
		expect(result.current).toBe("a at 9:42");
	});

	it("lets go when the key changes, so one user's credits never show under another's lookup", () => {
		const { result, rerender } = renderHook<string | null | undefined, Props>(
			held,
			{ initialProps: { key: "user_a", value: "a" } }
		);

		rerender({ key: "user_b", value: undefined });
		expect(result.current).toBeUndefined();

		rerender({ key: "user_b", value: null });
		expect(result.current).toBeNull();
	});
});
