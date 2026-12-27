import { createElement, type ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { renderTree } from "@/lib/test/mount-hook";
import { Gone } from "./gone";

const shown = vi.hoisted(() => ({
	action: undefined as { label: string; onPress: () => void } | undefined,
	lines: [] as { heard?: string; text: unknown }[],
}));
vi.mock("react-native", () => ({
	ScrollView: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("react-native-safe-area-context", () => ({
	useSafeAreaInsets: () => ({ bottom: 0, top: 0 }),
}));
vi.mock("./header/thread-header", () => ({ headerHeight: () => 100 }));
vi.mock("@/components/shared/app-text", () => ({
	AppText: (props: { accessibilityLabel?: string; children: ReactNode }) => {
		shown.lines.push({ heard: props.accessibilityLabel, text: props.children });
		return null;
	},
}));
vi.mock("@/components/shared/empty-state", () => ({
	EmptyState: ({
		action,
		title,
	}: {
		action?: typeof shown.action;
		title: string;
	}) => {
		shown.action = action;
		shown.lines.push({ text: title });
		return null;
	},
}));

beforeEach(() => {
	shown.lines = [];
});

it.each(["", "I was going to say"])(
	"points to Get help now in a chat taken from them, with %j unsent",
	(left) => {
		const onCopy = vi.fn();
		renderTree(createElement(Gone, { left, onCopy }));
		expect(shown.lines).toEqual([
			{ text: "This chat is no longer available" },
			{
				heard:
					"Need help now? Tap the Get help now button at the top, any time.",
				text: "Need help now? Tap the red lifebuoy at the top, any time.",
			},
		]);
		shown.action?.onPress();
		expect(onCopy.mock.calls).toEqual(left ? [[left]] : []);
	}
);

it("says no more than that a chat isn't here, for one that never was theirs", () => {
	renderTree(createElement(Gone, { onCopy: vi.fn() }));
	expect(shown.lines).toEqual([{ text: "This chat isn't here" }]);
});
