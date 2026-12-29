import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StoresReady } from "./stores-ready";

const app = vi.hoisted(() => ({ path: "/", ready: true }));
vi.mock("next/navigation", () => ({ usePathname: () => app.path }));
vi.mock("@/features/library/library-provider", () => ({
	useLibrary: () => ({ meta: { ready: app.ready } }),
}));
vi.mock("@/features/audio/audio-provider", () => ({
	useAudio: () => ({ meta: { ready: true } }),
}));

const page = () => (
	<StoresReady>
		<input aria-label="Text" />
	</StoresReady>
);

beforeEach(() => {
	app.ready = true;
});
afterEach(cleanup);

it.each(["/announcements/new", "/announcements/i1", "/chat-reports/r1"])(
	"keeps what is typed on %s when sign-in can't be refreshed for a moment",
	(path) => {
		app.path = path;
		const { rerender } = render(page());
		fireEvent.change(screen.getByLabelText("Text"), {
			target: { value: "Hello" },
		});
		app.ready = false;
		rerender(page());
		expect(screen.getByLabelText<HTMLInputElement>("Text").value).toBe("Hello");
	}
);

it("holds an editor back until its list is there", () => {
	app.path = "/library/box-breathing";
	app.ready = false;
	render(page());
	expect(screen.queryByLabelText("Text")).toBeNull();
	expect(screen.getByText("Loading content…")).toBeTruthy();
});
