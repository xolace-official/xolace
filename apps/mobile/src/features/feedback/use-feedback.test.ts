import { act } from "react";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { dropAllWords, keepWordsOf } from "@/lib/kept-words";
import { renderHook } from "@/lib/test/mount-hook";
import type { ConcernSubject } from "./feedback-model";
import { useFeedback } from "./use-feedback";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const submit = vi.hoisted(() => vi.fn(() => Promise.resolve(null)));

vi.mock("react", async (original) => {
	const { withEffectEventShim } = await import("@/lib/test/effect-event-shim");
	return withEffectEventShim(await original<typeof import("react")>());
});
vi.mock("convex/react", () => ({ useMutation: () => submit }));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({ userId: "user_a" }) }));
vi.mock("expo-router", () => ({
	router: {},
	useNavigation: () => ({ isFocused: () => true }),
	useRoute: () => ({ key: "feedback-1" }),
}));
vi.mock("posthog-react-native", () => ({ usePostHog: () => ({}) }));
vi.mock("@/components/shared/back-button", () => ({ goBack: vi.fn() }));
vi.mock("@/components/shared/toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/feedback-analytics", () => ({
	trackFeedbackSubmitted: vi.fn(),
	trackWhatsNewOpened: vi.fn(),
}));
vi.mock("@/lib/convex/use-stable-query", () => ({
	useStableQuery: () => true,
}));
vi.mock("@/store/store", () => ({ useAppStore: () => false }));
vi.mock("./use-discard-check", () => ({ useDiscardCheck: () => vi.fn() }));
vi.mock("./use-feedback-context", () => ({
	useFeedbackContext: (route?: string) => ({ route: route ?? "/feedback" }),
}));

const open = (from: string) =>
	renderHook(() => useFeedback({ step: "menu" }, from), null);

beforeEach(() => submit.mockClear());
afterEach(dropAllWords);

it("has their words back wherever it is opened next, and says where they were written", async () => {
	const sheet = open("/today");
	act(() => sheet.result().actions.setText("The menu froze"));
	expect(keepWordsOf(["feedback-1"])).toBe(true);
	sheet.unmount();

	const again = open("/kits");
	expect(again.result().state).toMatchObject({
		step: "report",
		text: "The menu froze",
	});
	await act(() => again.result().actions.send());
	expect(submit).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({ context: { route: "/today" } })
	);
	again.unmount();
});

it("says where it was opened, with nothing kept", async () => {
	const sheet = open("/kits");
	act(() => sheet.result().actions.setText("The menu froze"));
	await act(() => sheet.result().actions.send());
	expect(submit).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({ context: { route: "/kits" } })
	);
	sheet.unmount();
});

const about = (conversationId?: string, from = "/connect") =>
	renderHook(
		() =>
			useFeedback(
				{
					kind: "concern",
					step: "report",
					subject: {
						conversationId,
						name: "Ash",
						profileId: "ash",
					} as ConcernSubject,
				},
				from
			),
		null
	);

it.each([
	["another chat", "chat_2"],
	["their page", undefined],
])(
	"sends a concern with the chat it was written in, though finished from %s",
	async (_, elsewhere) => {
		const sheet = about("chat_1");
		act(() => sheet.result().actions.setText("They asked where I live"));
		keepWordsOf(["feedback-1"]);
		sheet.unmount();

		const again = about(elsewhere);
		act(() => again.result().actions.setText("They asked where I live, twice"));
		await act(() => again.result().actions.send());
		expect(submit).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				conversationId: "chat_1",
				subjectProfileId: "ash",
			})
		);
		again.unmount();
	}
);

it("sends new words with the chat they are in now, once the ones that came back are cleared", async () => {
	const sheet = about("chat_1", "/chat/1");
	act(() => sheet.result().actions.setText("They asked where I live"));
	keepWordsOf(["feedback-1"]);
	sheet.unmount();

	const again = about("chat_2", "/chat/2");
	act(() => again.result().actions.setText(" "));
	act(() => again.result().actions.setText("They asked for money"));
	await act(() => again.result().actions.send());
	expect(submit).toHaveBeenCalledExactlyOnceWith(
		expect.objectContaining({
			context: { route: "/chat/2" },
			conversationId: "chat_2",
		})
	);
	again.unmount();
});
