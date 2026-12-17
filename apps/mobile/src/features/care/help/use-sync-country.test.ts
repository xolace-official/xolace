/**
 * Reporting the device's region as the account's country. Failure modes: two
 * devices answer each other's write forever; a failed write is never tried
 * again, or is tried forever; the phone's region changes and the new one is
 * never reported.
 */
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { countryRetryIn } from "./country-report";
import { useSyncCountry } from "./use-sync-country";

vi.mock("@xolace/backend/api", () => ({
	api: { preferences: { country: { setCountry: "setCountry" } } },
}));

const setCountry = vi.hoisted(() =>
	vi.fn<(args: { regionCode: string }) => Promise<null>>()
);
vi.mock("convex/react", () => ({ useMutation: () => setCountry }));

const device = vi.hoisted(() => ({ region: "GB" }));
vi.mock("expo-localization", () => ({
	useLocales: () => [{ regionCode: device.region }],
}));

interface Props {
	accountId: string;
	country?: string;
}

const mount = (props: Props) =>
	renderHook(
		(p: Props) => useSyncCountry({ country: p.country }, p.accountId),
		props
	);

/** Lets a settled write's handlers run, then moves the clock on `ms`. */
const wait = (ms: number) =>
	act(async () => {
		await vi.advanceTimersByTimeAsync(ms);
	});

const sent = () => setCountry.mock.calls.map(([args]) => args.regionCode);

describe("useSyncCountry", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.spyOn(console, "warn").mockImplementation(() => undefined);
		device.region = "GB";
		setCountry.mockReset();
		setCountry.mockResolvedValue(null);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("doesn't answer another device's write with its own region again", async () => {
		const hook = mount({ accountId: "user_a" });
		await wait(0);
		hook.rerender({ accountId: "user_a", country: "GB" });
		hook.rerender({ accountId: "user_a", country: "US" });
		await wait(0);
		expect(sent()).toEqual(["GB"]);
		hook.unmount();
	});

	it("tries a failed write again, then stops", async () => {
		setCountry.mockRejectedValue(new Error("refused"));
		const hook = mount({ accountId: "user_a" });
		await wait(0);
		expect(sent()).toEqual(["GB"]);
		for (let failures = 1; countryRetryIn(failures) !== null; failures++) {
			// biome-ignore lint/performance/noAwaitInLoops: each wait steps fake time to the next retry, and the count is checked after each one
			await wait(countryRetryIn(failures) ?? 0);
			expect(sent()).toHaveLength(failures + 1);
		}
		await wait(10 * 60_000);
		expect(sent()).toHaveLength(4);
		hook.unmount();
	});

	it("stops trying once the write lands", async () => {
		setCountry.mockRejectedValueOnce(new Error("refused"));
		const hook = mount({ accountId: "user_a" });
		await wait(0);
		await wait(countryRetryIn(1) ?? 0);
		await wait(10 * 60_000);
		expect(sent()).toEqual(["GB", "GB"]);
		hook.unmount();
	});

	it("reports a new region when the phone's region changes", async () => {
		const hook = mount({ accountId: "user_a" });
		await wait(0);
		device.region = "FR";
		hook.rerender({ accountId: "user_a", country: "GB" });
		await wait(0);
		expect(sent()).toEqual(["GB", "FR"]);
		hook.unmount();
	});

	it("reports again for another account", async () => {
		const hook = mount({ accountId: "user_a" });
		await wait(0);
		hook.rerender({ accountId: "user_b", country: "US" });
		await wait(0);
		expect(sent()).toEqual(["GB", "GB"]);
		hook.unmount();
	});

	it("tries nothing more once it's unmounted", async () => {
		setCountry.mockRejectedValue(new Error("refused"));
		const hook = mount({ accountId: "user_a" });
		await wait(0);
		hook.unmount();
		await wait(10 * 60_000);
		expect(sent()).toEqual(["GB"]);
	});
});
