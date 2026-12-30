import { createElement, Fragment } from "react";
import { Platform, StatusBar } from "react-native";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import { AppStatusBar } from "./app-status-bar";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const app = vi.hoisted(() => ({
	/** The mounted bars in the order they mounted. The last one wins, as in React Native. */
	bars: [] as { barStyle?: string }[],
	launch: { phase: "gone", scheme: "light" },
	phone: "light",
	picked: { colorThemeId: "default", theme: "light" },
	theme: "light",
}));

vi.mock("react-native", async () => {
	const { useEffect, useRef } = await import("react");
	return {
		Platform: { OS: "ios" },
		StatusBar: ({ barStyle }: { barStyle?: string }) => {
			const bar = useRef<{ barStyle?: string }>({}).current;
			useEffect(() => {
				app.bars.push(bar);
				return () => {
					app.bars.splice(app.bars.indexOf(bar), 1);
				};
			}, [bar]);
			useEffect(() => {
				bar.barStyle = barStyle;
			}, [bar, barStyle]);
			return null;
		},
		useColorScheme: () => app.phone,
	};
});
vi.mock("@/store/store", () => ({
	useAppStore: (pick: (state: typeof app.picked) => unknown) =>
		pick(app.picked),
}));

vi.mock("@/design/scheme", () => ({ useScheme: () => app.theme }));
vi.mock("./launch-store", () => ({
	useLaunch: (pick: (state: typeof app.launch) => unknown) => pick(app.launch),
}));

afterEach(() => {
	Platform.OS = "ios";
	app.phone = "light";
	app.picked = { colorThemeId: "default", theme: "light" };
});

function iconsOver(theme: string, launch: typeof app.launch) {
	app.theme = theme;
	app.launch = launch;
	const tree = renderTree(createElement(AppStatusBar));
	const icons = app.bars.at(-1)?.barStyle;
	tree.unmount();
	return icons;
}

it.each(["ios", "android"] as const)(
	"draws icons that show on the app's theme, whatever the phone is set to, on %s",
	(os) => {
		Platform.OS = os;
		const gone = { phase: "gone", scheme: "light" };
		expect(iconsOver("dark", gone)).toBe("light-content");
		expect(iconsOver("light", { ...gone, scheme: "dark" })).toBe(
			"dark-content"
		);
	}
);

it.each(["ios", "android"] as const)(
	"draws icons that show on the launch cover while it is up, on %s",
	(os) => {
		Platform.OS = os;
		expect(iconsOver("light", { phase: "cover", scheme: "dark" })).toBe(
			"light-content"
		);
		expect(iconsOver("dark", { phase: "cover", scheme: "light" })).toBe(
			"dark-content"
		);
	}
);

it("leaves the icons to iOS while the app looks as the phone does, and takes them back for the night theme", () => {
	const gone = { phase: "gone", scheme: "light" };
	app.picked = { colorThemeId: "default", theme: "system" };
	expect(iconsOver("light", gone)).toBe("default");
	expect(iconsOver("dark", gone)).toBe("light-content");
	app.phone = "dark";
	expect(iconsOver("dark", gone)).toBe("default");
	// A theme of its own doesn't follow the phone, which then says what the app itself forced.
	app.picked = { colorThemeId: "reverie", theme: "system" };
	expect(iconsOver("dark", gone)).toBe("light-content");
	app.picked = { colorThemeId: "default", theme: "dark" };
	expect(iconsOver("dark", gone)).toBe("light-content");
});

it("never leaves them to Android", () => {
	Platform.OS = "android";
	app.picked = { colorThemeId: "default", theme: "system" };
	expect(iconsOver("light", { phase: "gone", scheme: "light" })).toBe(
		"dark-content"
	);
});

it("stays under a screen's own bar when the theme turns while that screen is open", () => {
	app.theme = "light";
	app.launch = { phase: "gone", scheme: "light" };
	app.picked = { colorThemeId: "default", theme: "system" };
	const screen = () =>
		createElement(
			Fragment,
			null,
			createElement(AppStatusBar),
			createElement(StatusBar, { barStyle: "dark-content" })
		);
	const tree = renderTree(screen());
	app.theme = "dark";
	tree.rerender(screen());
	expect(app.bars.map((bar) => bar.barStyle)).toEqual([
		"light-content",
		"dark-content",
	]);
	tree.unmount();
});
