import { afterEach, describe, expect, it, vi } from "vitest";
import { localDay } from "./date";

describe("localDay", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("doesn't depend on the device's locale data", () => {
		// Some devices format en-CA as M/d/yyyy; the server rejects that day
		// (Sentry REACT-NATIVE-6J).
		vi.spyOn(Date.prototype, "toLocaleDateString").mockReturnValue("12/2/2026");
		vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
			throw new Error("no Intl");
		});
		expect(localDay(new Date(2026, 11, 2, 15, 32))).toBe("2026-12-02");
	});
});
