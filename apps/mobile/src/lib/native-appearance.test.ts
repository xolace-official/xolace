import { describe, expect, it, vi } from "vitest";

const onWindow = vi.hoisted(() => vi.fn());

vi.mock("react-native", () => ({
	Appearance: {
		getColorScheme: vi.fn(() => "dark"),
		setColorScheme: onWindow,
	},
}));

// Like Uniwind 1.13: Default's adaptive names force native appearance, every other name resets
// it, through whatever `Appearance.setColorScheme` is at the time of the call.
vi.mock("uniwind", async () => {
	const { Appearance } = await import("react-native");
	return {
		Uniwind: {
			setTheme: vi.fn((name: string) =>
				Appearance.setColorScheme(
					name === "light" || name === "dark" ? name : "auto"
				)
			),
		},
	};
});

const appGlobal = globalThis as { __xolaceNativeAppearance?: unknown };

async function launch() {
	vi.resetModules();
	onWindow.mockClear();
	appGlobal.__xolaceNativeAppearance = undefined;
	const { Appearance } = await import("react-native");
	Appearance.setColorScheme = onWindow;
	const { Uniwind } = await import("uniwind");
	const appearance = await import("./native-appearance");
	return { ...appearance, Uniwind };
}

describe("native appearance", () => {
	it("holds a wish back while the cover is up, not even a frame reaches the window", async () => {
		const { applyTheme, setNativeAppearance, Uniwind } = await launch();
		applyTheme("light");
		setNativeAppearance("light");
		expect(Uniwind.setTheme).toHaveBeenCalledWith("light");
		expect(onWindow).not.toHaveBeenCalled();
	});

	it("keeps only the last of several wishes and applies it on release", async () => {
		const { applyTheme, setNativeAppearance, releaseNativeAppearance } =
			await launch();
		applyTheme("light");
		setNativeAppearance("system");
		applyTheme("ocean-dark" as never);
		setNativeAppearance("dark");
		releaseNativeAppearance();
		expect(onWindow).toHaveBeenCalledTimes(1);
		expect(onWindow).toHaveBeenCalledWith("dark");
	});

	it("drops Uniwind's write for a custom theme, so the app's own light or dark stands", async () => {
		const {
			applyTheme,
			setNativeAppearance,
			releaseNativeAppearance,
			Uniwind,
		} = await launch();
		applyTheme("dark");
		setNativeAppearance("dark");
		applyTheme("night-dark" as never);
		expect(Uniwind.setTheme).toHaveBeenLastCalledWith("night-dark");
		releaseNativeAppearance();
		expect(onWindow).toHaveBeenCalledExactlyOnceWith("dark");
		applyTheme("ocean-dark" as never);
		expect(onWindow).toHaveBeenCalledTimes(1);
		const { Appearance } = await import("react-native");
		expect(Appearance.setColorScheme).toBe(onWindow);
	});
});
