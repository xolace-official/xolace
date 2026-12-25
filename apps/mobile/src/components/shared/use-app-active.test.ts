import { act } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook } from "@/lib/test/mount-hook";
import { useAppActive } from "./use-app-active";

const app = vi.hoisted(() => {
	const heard = new Set<(state: string) => void>();
	return { heard, onSubscribe: (): void => undefined, state: "active" };
});
vi.mock("react-native", () => ({
	AppState: {
		addEventListener: (_: string, listener: (state: string) => void) => {
			app.onSubscribe();
			app.heard.add(listener);
			return { remove: () => app.heard.delete(listener) };
		},
		get currentState() {
			return app.state;
		},
	},
}));

beforeEach(() => {
	app.heard.clear();
	app.onSubscribe = () => undefined;
	app.state = "active";
});

it("follows the app to the background and back", () => {
	const active = renderHook(() => useAppActive(), undefined);
	expect(active.result()).toBe(true);
	for (const state of ["background", "active"]) {
		app.state = state;
		act(() => {
			for (const listener of app.heard) {
				listener(state);
			}
		});
		expect(active.result()).toBe(state === "active");
	}
});

it("notices the app coming to the front between its first draw and its listening", () => {
	app.state = "background";
	app.onSubscribe = () => {
		app.state = "active";
	};
	const active = renderHook(() => useAppActive(), undefined);
	expect(active.result()).toBe(true);
});
