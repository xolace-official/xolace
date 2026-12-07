import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useHeld } from "./use-held";

interface Props {
	key: string;
	value: string | null | undefined;
}
const held = ({ key, value }: Props) => useHeld(value, key);

describe("useHeld", () => {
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
