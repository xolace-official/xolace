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
});
