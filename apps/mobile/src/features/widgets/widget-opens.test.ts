import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import {
	noteWidgetOpen,
	resetWidgetOpensForTest,
	useRecordWidgetOpens,
} from "./widget-opens";

type Record = (args: { event: "opened" }) => Promise<unknown>;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const mount = (record: Record) =>
	renderHook((p: { record: Record }) => useRecordWidgetOpens(p.record), {
		record,
	});

afterEach(() => {
	resetWidgetOpensForTest();
});

describe("useRecordWidgetOpens", () => {
	it("reports an open from before sign-in once the host mounts", async () => {
		noteWidgetOpen("xolace://voice-vent?from=widget");
		const record = vi.fn<Record>(() => Promise.resolve(null));
		const hook = mount(record);
		await settle();
		expect(record).toHaveBeenCalledExactlyOnceWith({ event: "opened" });
		hook.unmount();
	});

	it("sends one report for opens that land while one is in flight", async () => {
		let resolve: () => void = () => undefined;
		const record = vi.fn<Record>(
			() =>
				new Promise((r) => {
					resolve = () => r(null);
				})
		);
		const hook = mount(record);
		noteWidgetOpen("xolace://?from=widget");
		noteWidgetOpen("xolace://voice-vent?from=widget");
		expect(record).toHaveBeenCalledTimes(1);
		resolve();
		await settle();
		hook.unmount();
		mount(record).unmount();
		expect(record).toHaveBeenCalledTimes(1);
	});

	it("keeps an open noted after sign-out pending, though the last account's report lands later", async () => {
		let resolve: () => void = () => undefined;
		const slow = vi.fn<Record>(
			() =>
				new Promise((r) => {
					resolve = () => r(null);
				})
		);
		noteWidgetOpen("xolace://?from=widget");
		// Account A's report is in flight when A signs out.
		mount(slow).unmount();
		// Signed out, the widget opens the app; then A's report lands.
		noteWidgetOpen("xolace://?from=widget");
		resolve();
		await settle();

		// Account B signs in: the open after sign-out is still B's to report.
		const record = vi.fn<Record>(() => Promise.resolve(null));
		const hook = mount(record);
		await settle();
		expect(record).toHaveBeenCalledExactlyOnceWith({ event: "opened" });
		hook.unmount();
	});

	it("keeps a failed report pending for the next mount", async () => {
		noteWidgetOpen("xolace://?from=widget");
		const failing = vi.fn<Record>(() => Promise.reject(new Error("offline")));
		mount(failing).unmount();
		await settle();

		const record = vi.fn<Record>(() => Promise.resolve(null));
		const hook = mount(record);
		await settle();
		expect(record).toHaveBeenCalledTimes(1);
		hook.unmount();
	});
});
