import { describe, expect, it, vi } from "vitest";
import { createLayerBack } from "@/components/shared/layer-back";

describe("a layer's back", () => {
	it("is not taken while nothing in the layer is open", () => {
		expect(createLayerBack().takeBack()).toBe(false);
	});

	it("closes what opened last, and only that", () => {
		const back = createLayerBack();
		const first = vi.fn();
		const second = vi.fn();
		back.add(first);
		back.add(second);

		expect(back.takeBack()).toBe(true);
		expect(second).toHaveBeenCalledOnce();
		expect(first).not.toHaveBeenCalled();
	});

	it("takes one back per open thing, even before what it closed has gone", () => {
		const back = createLayerBack();
		const close = vi.fn();
		back.add(close);

		expect(back.takeBack()).toBe(true);
		expect(back.takeBack()).toBe(false);
		expect(close).toHaveBeenCalledOnce();
	});

	it("is the layer's again once what was open has closed", () => {
		const back = createLayerBack();
		const remove = back.add(vi.fn());
		remove();

		expect(back.takeBack()).toBe(false);
	});
});
