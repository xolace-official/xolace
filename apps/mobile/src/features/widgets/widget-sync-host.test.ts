import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, renderTree } from "@/lib/test/mount-hook";
import { clearWidget } from "@/lib/widgets/widget-store";
import {
	useClearWidgetWhileSignedOut,
	WidgetSyncHost,
} from "./widget-sync-host";

vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/widgets/widget-store", () => ({
	clearWidget: vi.fn(() => Promise.resolve()),
}));
vi.mock("./use-widget-sync", () => ({ useWidgetSync: vi.fn() }));
vi.mock("./use-widget-opens", () => ({ useWidgetOpens: vi.fn() }));
vi.mock("./use-widget-placed", () => ({ useWidgetPlaced: vi.fn() }));

describe("WidgetSyncHost", () => {
	afterEach(() => {
		vi.clearAllMocks();
	});

	it("leaves the widget alone when it unmounts, since unmounting isn't signing out", () => {
		// Android recreates the activity on a font-size change or a back out of
		// the app: the tree unmounts while the user is still signed in.
		const tree = renderTree(createElement(WidgetSyncHost));
		tree.unmount();
		expect(clearWidget).not.toHaveBeenCalled();
	});
});

describe("useClearWidgetWhileSignedOut", () => {
	afterEach(() => {
		vi.clearAllMocks();
	});

	it("clears the widget once Clerk says the session is gone", () => {
		const hook = renderHook(
			(p: { signedOut: boolean }) => useClearWidgetWhileSignedOut(p.signedOut),
			{ signedOut: false }
		);
		expect(clearWidget).not.toHaveBeenCalled();
		hook.rerender({ signedOut: true });
		expect(clearWidget).toHaveBeenCalledTimes(1);
		hook.unmount();
	});
});
