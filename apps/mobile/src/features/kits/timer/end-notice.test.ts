import { describe, expect, it, vi } from "vitest";
import { replaceNotice } from "./end-notice";

const set = (id: string | null) => Promise.resolve(id);

describe("a kit timer's end notice, set again", () => {
	it("calls off the old notice once the new one is set", async () => {
		const cancel = vi.fn(async () => undefined);
		expect(
			await replaceNotice(set("generic"), set("named"), false, cancel)
		).toBe("named");
		expect(cancel).toHaveBeenCalledWith("generic");
	});

	it("keeps the generic notice when naming the item can't be set", async () => {
		const cancel = vi.fn(async () => undefined);
		expect(await replaceNotice(set("generic"), set(null), false, cancel)).toBe(
			"generic"
		);
		expect(cancel).not.toHaveBeenCalled();
	});

	it("calls off a named notice once the name is taken back, even with nothing in its place", async () => {
		const cancel = vi.fn(async () => undefined);
		expect(
			await replaceNotice(set("named"), set(null), true, cancel)
		).toBeNull();
		expect(cancel).toHaveBeenCalledWith("named");
	});

	it("sets the first notice with nothing to call off", async () => {
		const cancel = vi.fn(async () => undefined);
		expect(await replaceNotice(set(null), set("generic"), false, cancel)).toBe(
			"generic"
		);
		expect(cancel).not.toHaveBeenCalled();
	});
});
