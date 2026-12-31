/**
 * Failure mode: the opening questions are first read once onboarding ends, so someone who
 * goes straight to Reflect gets the built-in question, not the one built on their topic.
 */
import { createElement, type ReactNode, useEffect } from "react";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import RootLayout from "@/app/_layout";
import { renderTree } from "@/lib/test/mount-hook";
import type { RootGate } from "./root-gate";

vi.hoisted(() => {
	vi.resetModules();
	vi.stubGlobal("__DEV__", false);
});
afterAll(() => {
	vi.unstubAllGlobals();
	vi.resetModules();
});

const app = vi.hoisted(() => ({
	gate: "loading" as RootGate,
	log: [] as string[],
	nothing: () => null,
	through: ({ children }: { children?: ReactNode }) => children,
}));

vi.mock("./use-root-gate", () => ({ useRootGate: () => app.gate }));
vi.mock("@/features/reflect/session/use-opening-questions", () => ({
	OpeningQuestionsHost: () => {
		useEffect(() => {
			app.log.push("mounted");
			return () => {
				app.log.push("unmounted");
			};
		}, []);
		return null;
	},
}));

vi.mock("@/lib/clerk-online-polyfill", () => ({}));
vi.mock("@/global.css", () => ({}));
vi.mock("@/lib/theme-bootstrap", () => ({}));
vi.mock("@clerk/expo", () => ({ useAuth: () => ({}) }));
vi.mock("@sentry/react-native", () => ({
	addBreadcrumb: app.nothing,
	init: app.nothing,
	mobileReplayIntegration: app.nothing,
	setUser: app.nothing,
	wrap: (root: unknown) => root,
}));
vi.mock("convex/react", () => ({ useConvexAuth: () => ({}) }));
vi.mock("expo-observe", () => ({
	Observe: { configure: app.nothing },
	ObserveRoot: { wrap: (root: unknown) => root },
}));
vi.mock("expo-router", () => ({
	Stack: Object.assign(app.nothing, {
		Protected: app.nothing,
		Screen: app.nothing,
	}),
	useGlobalSearchParams: () => ({}),
	usePathname: () => "/",
}));
vi.mock("expo-splash-screen", () => ({
	preventAutoHideAsync: app.nothing,
	setOptions: app.nothing,
}));
vi.mock("heroui-native", () => ({ useThemeColor: () => "" }));
vi.mock("posthog-react-native", () => ({
	usePostHog: () => ({ screen: app.nothing }),
}));
vi.mock("react-native-pulsar", () => ({
	Settings: { enableSound: app.nothing, preloadPresets: app.nothing },
}));
vi.mock("@/components/shared/route-error", () => ({ RouteError: app.nothing }));
vi.mock("@/design/fonts", () => ({ useLaunchFonts: () => true }));
vi.mock("@/features/app-update/use-required-update", () => ({
	useRequiredUpdate: () => false,
}));
vi.mock("@/features/app-update/use-update-prompt", () => ({
	useUpdatePrompt: app.nothing,
}));
vi.mock("@/features/today/use-early-today", () => ({
	useEarlyToday: app.nothing,
}));
vi.mock("@/features/care/help/use-sync-country", () => ({
	useSyncCountry: app.nothing,
}));
vi.mock("@/features/chat/cache/use-chat-local-data", () => ({
	useChatLocalData: app.nothing,
}));
vi.mock("@/features/launch/app-status-bar", () => ({
	AppStatusBar: app.nothing,
}));
vi.mock("@/features/launch/launch-cover", () => ({ LaunchCover: app.nothing }));
vi.mock("@/features/launch/launch-hold", () => ({ LaunchHold: app.nothing }));
vi.mock("@/features/launch/launch-store", () => ({
	useLaunchRevealed: () => true,
}));
vi.mock("./launch-link", () => ({ useLaunchLink: app.nothing }));
vi.mock("./presented-routes", () => ({ isPresentedRoute: () => false }));
vi.mock("@/features/widgets/widget-sync-host", () => ({
	useClearWidgetWhileSignedOut: app.nothing,
}));
vi.mock("@/lib/connection/use-connection", () => ({
	useCantReachXolace: () => false,
}));
vi.mock("@/lib/convex/client", () => ({}));
vi.mock("@/lib/convex/use-full-context", () => ({
	useFullContext: () => undefined,
}));
vi.mock("@/lib/navigation-gate", () => ({
	useLetGoOutsideApp: app.nothing,
	useNavigationHeld: () => false,
}));
vi.mock("@/lib/reflect-draft", () => ({ ReflectDraftGuard: app.nothing }));
vi.mock("@/lib/launch-steps", () => ({ useLaunchStep: app.nothing }));
vi.mock("@/lib/root-screen", () => ({ outsideSheet: () => ({}) }));
vi.mock("@/lib/screen-name", () => ({
	OBSERVE_FILTERED_PARAMS: [],
	screenName: () => null,
}));
vi.mock("@/lib/stream-chat/chat-local-data-guard", () => ({
	ChatLocalDataGuard: app.nothing,
}));
vi.mock("@/lib/use-kept-words", () => ({
	useDropWordsWhileSignedOut: app.nothing,
}));
vi.mock("@/lib/use-posthog-identity", () => ({
	usePostHogIdentity: app.nothing,
}));
vi.mock("@/providers/nav-theme-provider", () => ({
	NavThemeProvider: app.through,
}));
vi.mock("@/providers/root-provider", () => ({ RootProvider: app.through }));
vi.mock("@/store/store", () => ({ useAppStore: () => false }));

beforeEach(() => {
	app.log = [];
});

it("reads the opening questions during onboarding, and keeps them as it ends", () => {
	app.gate = "(first-run)";
	const tree = renderTree(createElement(RootLayout, {}));
	expect(app.log).toEqual([]);
	app.gate = "(intake)";
	tree.rerender(createElement(RootLayout, {}));
	expect(app.log).toEqual(["mounted"]);
	app.gate = "(protected)";
	tree.rerender(createElement(RootLayout, {}));
	expect(app.log).toEqual(["mounted"]);
	tree.unmount();
});
