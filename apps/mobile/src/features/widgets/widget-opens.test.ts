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
});
