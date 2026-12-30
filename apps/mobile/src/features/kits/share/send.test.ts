/** What the check of a kit's words comes back with, after a tap opened a screen over the sheet. */
import { act } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "@/components/shared/toast";
import { fakeScreen } from "@/lib/test/fake-screen";
import { renderHook } from "@/lib/test/mount-hook";
import { useSendFix } from "./use-send-fix";
import { useSendLink } from "./use-send-link";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const app = vi.hoisted(() => ({
	result: { code: "crisis", ok: false } as object,
	screen: { isFocused: () => true } as unknown,
}));

vi.mock("convex/react", () => ({
	useAction: () => () => Promise.resolve(app.result),
}));
vi.mock("expo-router", () => ({ useNavigation: () => app.screen }));
vi.mock("posthog-react-native", () => ({ usePostHog: () => ({}) }));
vi.mock("@sentry/react-native", () => ({ captureException: vi.fn() }));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/kit-analytics", () => ({ trackKitLinkShared: vi.fn() }));
vi.mock("./native-share", () => ({ shareLink: () => Promise.resolve(true) }));
vi.mock("../use-here", () => ({
	useHere: () => ({
		get current() {
			return (app.screen as { isFocused: () => boolean }).isFocused();
		},
	}),
}));

const answers = { onAsk: vi.fn(), onCrisis: vi.fn(), onSent: vi.fn() };
const kit = { kitId: "k1" } as never;
const useLink = () => {
	const { send } = useSendLink(answers);
	return () => send(kit, { ownKit: true });
};
const useFix = () => {
	const { send } = useSendFix(answers);
	return () => send(kit);
};

let screen = fakeScreen();
beforeEach(() => {
	vi.clearAllMocks();
	screen = fakeScreen();
	app.screen = screen;
});

describe.each([
	["Sharing a kit", useLink],
	["Sending a fix", useFix],
])("%s", (_, hook) => {
	const send = async () => {
		const sheet = renderHook(hook, null);
		await act(async () => {
			await sheet.result()();
		});
		return sheet;
	};

	it("shows crisis help at once in front", async () => {
		app.result = { code: "crisis", ok: false };
		const sheet = await send();
		expect(answers.onCrisis).toHaveBeenCalledOnce();
		sheet.unmount();
	});

	it("shows it once they are back, after a tap opened another screen", async () => {
		app.result = { code: "crisis", ok: false };
		screen.openOver();
		const sheet = await send();
		expect(answers.onCrisis).not.toHaveBeenCalled();
		screen.comeBack();
		expect(answers.onCrisis).toHaveBeenCalledOnce();
		sheet.unmount();
	});

	it.each(["ask", "closed"])("drops a %s over that screen", async (code) => {
		app.result = { code, ok: false };
		screen.openOver();
		const sheet = await send();
		screen.comeBack();
		expect(answers.onAsk).not.toHaveBeenCalled();
		expect(toast).not.toHaveBeenCalled();
		sheet.unmount();
	});
});
