import { afterEach, describe, expect, it, vi } from "vitest";
import { localDay } from "./date";

describe("localDay", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("is the device's calendar day as YYYY-MM-DD, zero-padded", () => {
		expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
		expect(localDay(new Date(2026, 11, 31, 0, 0))).toBe("2026-12-31");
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
