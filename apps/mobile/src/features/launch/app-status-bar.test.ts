import type { StatusBarProps } from "expo-status-bar";
import { createElement } from "react";
import { Platform } from "react-native";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import { AppStatusBar } from "./app-status-bar";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const app = vi.hoisted(() => ({
	drawn: [] as (string | undefined)[],
	launch: { phase: "gone", scheme: "light" },
	phone: "light",
	picked: { colorThemeId: "default", theme: "light" },
	theme: "light",
}));

vi.mock("react-native", () => ({
	Platform: { OS: "ios" },
	useColorScheme: () => app.phone,
}));
vi.mock("@/store/store", () => ({
	useAppStore: (pick: (state: typeof app.picked) => unknown) =>
		pick(app.picked),
}));

vi.mock("expo-status-bar", () => ({
	StatusBar: ({ style }: StatusBarProps) => {
		app.drawn.push(style);
		return null;
	},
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
	app.drawn = [];
	renderTree(createElement(AppStatusBar)).unmount();
	return app.drawn.at(-1);
}

it.each(["ios", "android"] as const)(
	"draws icons that show on the app's theme, whatever the phone is set to, on %s",
	(os) => {
		Platform.OS = os;
		const gone = { phase: "gone", scheme: "light" };
		expect(iconsOver("dark", gone)).toBe("light");
		expect(iconsOver("light", { ...gone, scheme: "dark" })).toBe("dark");
	}
);

it.each(["ios", "android"] as const)(
	"draws icons that show on the launch cover while it is up, on %s",
	(os) => {
		Platform.OS = os;
		expect(iconsOver("light", { phase: "cover", scheme: "dark" })).toBe(
			"light"
		);
		expect(iconsOver("dark", { phase: "cover", scheme: "light" })).toBe("dark");
	}
);

it("leaves the icons to iOS while the app looks as the phone does, and takes them back for the night theme", () => {
	const gone = { phase: "gone", scheme: "light" };
	app.picked = { colorThemeId: "default", theme: "system" };
	expect(iconsOver("light", gone)).toBeUndefined();
	expect(iconsOver("dark", gone)).toBe("light");
	app.phone = "dark";
	expect(iconsOver("dark", gone)).toBeUndefined();
	// A theme of its own doesn't follow the phone, which then says what the app itself forced.
	app.picked = { colorThemeId: "reverie", theme: "system" };
	expect(iconsOver("dark", gone)).toBe("light");
	app.picked = { colorThemeId: "default", theme: "dark" };
	expect(iconsOver("dark", gone)).toBe("light");
});

it("never leaves them to Android", () => {
	Platform.OS = "android";
	app.picked = { colorThemeId: "default", theme: "system" };
	expect(iconsOver("light", { phase: "gone", scheme: "light" })).toBe("dark");
});
