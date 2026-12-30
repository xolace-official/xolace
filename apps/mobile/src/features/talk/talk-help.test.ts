/** Talk's own crisis card is crisis help drawn inside a page: late lines wait while it is up. */
import { act, createElement } from "react";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { isHelpOpen } from "@/lib/open-help";
import { renderHook, renderTree } from "@/lib/test/mount-hook";
import { TALK_COPY } from "./copy";
import { HELP } from "./dev/fixtures";
import { TalkHelp } from "./stage/talk-help";
import { useTalkScreenData } from "./use-talk-screen";

// Files in a worker share loaded modules, which keep the mocks they loaded with.
vi.hoisted(() => vi.resetModules());
afterAll(() => {
	vi.resetModules();
});

const nothing = vi.hoisted(() => () => null);
const phone = vi.hoisted(() => ({ openURL: vi.fn(), toast: vi.fn() }));

// The test renderer's React is older than useEffectEvent.
vi.mock("react", async (original) => ({
	...(await original<typeof import("react")>()),
	useEffectEvent: (does: () => void) => does,
}));
vi.mock("react-native", () => ({
	Linking: { openURL: phone.openURL },
	ScrollView: nothing,
	View: nothing,
}));
vi.mock("react-native-reanimated", () => {
	const fade = { duration: () => fade, reduceMotion: () => fade };
	return {
		default: { View: nothing },
		FadeIn: fade,
		FadeOut: fade,
		useAnimatedStyle: () => ({}),
	};
});
vi.mock("expo-router", () => ({
	router: { push: vi.fn() },
	useLocalSearchParams: () => ({}),
}));
vi.mock("expo-router/react-navigation", () => ({ useIsFocused: () => true }));
vi.mock("expo-audio", () => ({
	getRecordingPermissionsAsync: () => Promise.resolve({ status: "granted" }),
	requestRecordingPermissionsAsync: vi.fn(),
}));
vi.mock("convex/react", () => ({ useQuery: () => null }));
vi.mock("@/components/shared/app-text", () => ({ AppText: nothing }));
vi.mock("@/components/shared/press-scale", () => ({ PressScale: nothing }));
vi.mock("@/components/shared/toast", () => ({ toast: phone.toast }));
vi.mock("@/design/springs", () => ({ PLAY_AS_CHOSEN: {} }));
vi.mock("@/features/purchases/use-plus-entitlement", () => ({
	usePlusEntitlement: () => ({ status: "free" }),
}));
vi.mock("@/lib/credits/use-credits", () => ({ useCredits: () => undefined }));
vi.mock("@/lib/haptics", () => ({ playAffirmativePress: vi.fn() }));
vi.mock("@/lib/navigation-gate", () => ({ sendRoute: vi.fn() }));
vi.mock("@/lib/talk/talk-time", async (original) => ({
	...(await original<typeof import("@/lib/talk/talk-time")>()),
	talkCredits: () => null,
}));
vi.mock("@/lib/talk/use-companion-name", () => ({
	useCompanionName: () => "",
}));
vi.mock("@/lib/talk/use-talk-style", () => ({ useTalkStyle: () => ({}) }));
vi.mock("@/lib/talk/use-voice-preview", () => ({
	useVoicePreview: () => ({}),
}));
vi.mock("./motion/talk-motion", () => ({ LAYOUT: {} }));
vi.mock("./stage/help-resource", () => ({ HelpResource: nothing }));
vi.mock("./talk-model", async (original) => ({
	...(await original<typeof import("./talk-model")>()),
	phaseOf: () => "live",
}));
vi.mock("./use-talk", () => ({ useTalk: () => ({}) }));

afterEach(() => {
	vi.clearAllMocks();
});

const card = (level: keyof typeof HELP) =>
	renderTree(
		createElement(TalkHelp, {
			geo: { composerTop: 0, height: 0 } as Parameters<
				typeof TalkHelp
			>[0]["geo"],
			help: HELP[level],
			lift: { get: () => 0 } as Parameters<typeof TalkHelp>[0]["lift"],
			onOpen: vi.fn(),
			onResource: vi.fn(),
		})
	);

it("counts as help being open while it lists crisis lines, not while it only offers them", () => {
	const offer = card("elevated");
	expect(isHelpOpen()).toBe(false);
	offer.unmount();
	const lines = card("crisis");
	expect(isHelpOpen()).toBe(true);
	lines.unmount();
	expect(isHelpOpen()).toBe(false);
});

it("says at once that one of its lines can't open", async () => {
	phone.openURL.mockRejectedValue(new Error("no dialer"));
	const talk = renderHook(() => useTalkScreenData(), undefined);
	const [line] = HELP.crisis.resources;
	talk.result().actions.openResource(line);
	await act(() => Promise.resolve());
	expect(phone.toast).toHaveBeenCalledWith(TALK_COPY.live.cantOpen(line.type), {
		fromHelp: true,
	});
	talk.unmount();
});
