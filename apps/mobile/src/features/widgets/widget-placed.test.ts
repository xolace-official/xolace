import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useRecordWidgetPlaced } from "./widget-placed";

type Listener = (state: string) => void;
const appState = vi.hoisted(() => ({ listeners: new Set<Listener>() }));

vi.mock("react-native", () => ({
	AppState: {
		addEventListener: (_: string, listener: Listener) => {
			appState.listeners.add(listener);
			return { remove: () => appState.listeners.delete(listener) };
		},
	},
}));

type Record = (args: { event: "placed" }) => Promise<unknown>;
type IsPlaced = () => Promise<boolean>;

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const toForeground = () => {
	for (const listener of appState.listeners) {
		listener("background");
		listener("active");
	}
};
const mount = (record: Record, isPlaced: IsPlaced) =>
	renderHook(
		(p: { record: Record; isPlaced: IsPlaced }) =>
			useRecordWidgetPlaced(p.record, p.isPlaced),
		{ isPlaced, record }
	);
const ok = () => vi.fn<Record>(() => Promise.resolve(null));
const placed = (answer: boolean) =>
	vi.fn<IsPlaced>(() => Promise.resolve(answer));

afterEach(() => {
	appState.listeners.clear();
});

describe("useRecordWidgetPlaced", () => {
	it("reports a widget already placed when it mounts", async () => {
		const record = ok();
		const hook = mount(record, placed(true));
		await settle();
		expect(record).toHaveBeenCalledExactlyOnceWith({ event: "placed" });
		hook.unmount();
	});

	it("reports nothing while no widget is placed", async () => {
		const record = ok();
		const isPlaced = placed(false);
		const hook = mount(record, isPlaced);
		await settle();
		toForeground();
		await settle();
		expect(isPlaced).toHaveBeenCalledTimes(2);
		expect(record).not.toHaveBeenCalled();
		hook.unmount();
	});

	it("reports a widget placed while the app was away, on return", async () => {
		const record = ok();
		let answer = false;
		const hook = mount(record, () => Promise.resolve(answer));
		await settle();
		answer = true;
		toForeground();
		await settle();
		expect(record).toHaveBeenCalledExactlyOnceWith({ event: "placed" });
		hook.unmount();
	});

	it("stops asking once a report lands, while the same account stays signed in", async () => {
		const record = ok();
		const isPlaced = placed(true);
		const hook = mount(record, isPlaced);
		await settle();
		toForeground();
		await settle();
		toForeground();
		await settle();
		expect(isPlaced).toHaveBeenCalledTimes(1);
		expect(record).toHaveBeenCalledTimes(1);
		hook.unmount();
	});

	it("asks again for the next account to sign in, after one account's report landed", async () => {
		const isPlaced = placed(true);
		const first = ok();
		const a = mount(first, isPlaced);
		await settle();
		a.unmount();

		const second = ok();
		const b = mount(second, isPlaced);
		await settle();
		expect(second).toHaveBeenCalledExactlyOnceWith({ event: "placed" });
		b.unmount();
	});

	it("checks for the next account even while the last one's check is in flight", async () => {
		const slow = vi.fn<IsPlaced>(() => new Promise<boolean>(() => undefined));
		mount(ok(), slow).unmount();

		const record = ok();
		const hook = mount(record, placed(true));
		await settle();
		expect(record).toHaveBeenCalledExactlyOnceWith({ event: "placed" });
		hook.unmount();
	});

	it("asks again after a failed report", async () => {
		const failing = vi.fn<Record>(() => Promise.reject(new Error("offline")));
		const hook = mount(failing, placed(true));
		await settle();
		hook.unmount();

		const record = ok();
		const again = mount(record, placed(true));
		await settle();
		expect(record).toHaveBeenCalledTimes(1);
		again.unmount();
	});

	it("treats a device that can't answer as no widget", async () => {
		const record = ok();
		const hook = mount(record, () => Promise.reject(new Error("no module")));
		await settle();
		expect(record).not.toHaveBeenCalled();
		hook.unmount();
	});

	it("asks once while a check is in flight", async () => {
		let answer: (placed: boolean) => void = () => undefined;
		const isPlaced = vi.fn<IsPlaced>(
			() =>
				new Promise((r) => {
					answer = r;
				})
		);
		const record = ok();
		const hook = mount(record, isPlaced);
		toForeground();
		toForeground();
		expect(isPlaced).toHaveBeenCalledTimes(1);
		answer(true);
		await settle();
		expect(record).toHaveBeenCalledTimes(1);
		hook.unmount();
	});

	it("reports nothing once unmounted, even mid-check", async () => {
		let answer: (placed: boolean) => void = () => undefined;
		const record = ok();
		const hook = mount(
			record,
			() =>
				new Promise((r) => {
					answer = r;
				})
		);
		hook.unmount();
		answer(true);
		await settle();
		toForeground();
		await settle();
		expect(record).not.toHaveBeenCalled();
	});
});
