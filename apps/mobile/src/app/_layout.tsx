import "@/lib/clerk-online-polyfill";
// Early: opens the connection to Convex while the rest loads.
import "@/lib/convex/client";
import "@/global.css";
import "@/lib/theme-bootstrap";

import { useAuth } from "@clerk/expo";
import {
	addBreadcrumb,
	init as initSentry,
	mobileReplayIntegration,
	setUser,
	wrap as wrapWithSentry,
} from "@sentry/react-native";
import { useConvexAuth } from "convex/react";
import { Observe, ObserveRoot } from "expo-observe";
import { Stack, useGlobalSearchParams, usePathname } from "expo-router";
import {
	preventAutoHideAsync,
	setOptions as setSplashOptions,
} from "expo-splash-screen";
import { useThemeColor } from "heroui-native";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef } from "react";
import { Settings } from "react-native-pulsar";
import { useLaunchFonts } from "@/design/fonts";
import { useRequiredUpdate } from "@/features/app-update/use-required-update";
import { useUpdatePrompt } from "@/features/app-update/use-update-prompt";
import { useSyncCountry } from "@/features/care/help/use-sync-country";
import { useChatLocalData } from "@/features/chat/cache/use-chat-local-data";
import { AppStatusBar } from "@/features/launch/app-status-bar";
import { LaunchCover } from "@/features/launch/launch-cover";
import { LaunchHold } from "@/features/launch/launch-hold";
import { useLaunchRevealed } from "@/features/launch/launch-store";
import { useLaunchLink } from "@/features/navigation/launch-link";
import { isPresentedRoute } from "@/features/navigation/presented-routes";
import { isGroupOpen } from "@/features/navigation/root-gate";
import { useRootGate } from "@/features/navigation/use-root-gate";
import { OpeningQuestionsHost } from "@/features/reflect/session/use-opening-questions";
import { useEarlyToday } from "@/features/today/use-early-today";
import { useClearWidgetWhileSignedOut } from "@/features/widgets/widget-sync-host";
import { useCantReachXolace } from "@/lib/connection/use-connection";
import { useFullContext } from "@/lib/convex/use-full-context";
import { useLaunchStep } from "@/lib/launch-steps";
import { useLetGoOutsideApp, useNavigationHeld } from "@/lib/navigation-gate";
import { ReflectDraftGuard } from "@/lib/reflect-draft";
import { outsideSheet } from "@/lib/root-screen";
import { OBSERVE_FILTERED_PARAMS, screenName } from "@/lib/screen-name";
import { ChatLocalDataGuard } from "@/lib/stream-chat/chat-local-data-guard";
import { useDropWordsWhileSignedOut } from "@/lib/use-kept-words";
import { usePostHogIdentity } from "@/lib/use-posthog-identity";
import { NavThemeProvider } from "@/providers/nav-theme-provider";
import { RootProvider } from "@/providers/root-provider";
import { useAppStore } from "@/store/store";

initSentry({
	dsn: process.env.EXPO_PUBLIC_SENTRY_DNS,

	enableLogs: true,

	environment: __DEV__ ? "development" : "production",
	integrations: __DEV__ ? [] : [mobileReplayIntegration()],
	replaysOnErrorSampleRate: __DEV__ ? 0 : 1,

	replaysSessionSampleRate: __DEV__ ? 0 : 0.1,

	sendDefaultPii: false,
});

// Must run at module scope before any screen mounts; toggling after mount throws.
Observe.configure({
	integrations: {
		"expo-router": { filteredParams: [...OBSERVE_FILTERED_PARAMS] },
	},
});

preventAutoHideAsync();
setSplashOptions({ fade: false });

Settings.enableSound(false);
Settings.preloadPresets([
	"Herald",
	"Bloom",
	"Feather",
	"Propel",
	"Push",
	"Strike",
	"Cascade",
	"BellToll",
	"Wobble",
	"Peal",
	"Flick",
	"Thud",
	"Chirp",
	"Murmur",
	"Breath",
	"Swell",
	"Dewdrop",
]);

// Expo Router's boundary swallows render crashes, so RouteError reports to
// Sentry and Observe itself before showing a themed screen.
// biome-ignore lint/performance/noBarrelFile: Expo Router reads ErrorBoundary as a named export of the layout.
export { RouteError as ErrorBoundary } from "@/components/shared/route-error";

const NO_HEADER = { headerShown: false };
// The test sign-in (xolace://e2e-sign-in) exists only in dev clients and the `e2e`
// build profile. Outside the groups, so it opens whatever the gate shows.
const TEST_BUILD = __DEV__ || process.env.EXPO_PUBLIC_E2E === "1";
const ROOT_SCREEN_OPTIONS = { animation: "none", headerShown: false } as const;

const AppContent = () => {
	const introSeen = useAppStore((s) => s.introSeen);
	const seatHeld = useAppStore((s) => s.seatHeld);
	const accountPending = useAppStore((s) => s.accountPending);
	const { isAuthenticated, isLoading: isAuthLoading } = useConvexAuth();
	const cantReachXolace = useCantReachXolace();
	const { isSignedIn, isLoaded: isClerkLoaded, userId } = useAuth();
	const posthog = usePostHog();

	const context = useFullContext(!isAuthenticated || accountPending);
	usePostHogIdentity();
	useSyncCountry(context?.preferences, userId);
	const onboardingComplete =
		context === undefined
			? undefined
			: context.profile.onboardingComplete === true;
	useEarlyToday(
		isAuthenticated && !accountPending && onboardingComplete !== false
	);
	const pathname = usePathname();
	const updateRequired = useRequiredUpdate();
	const gate = useRootGate({
		authenticated: isAuthenticated,
		authLoading: isAuthLoading,
		cantReachXolace,
		onboardingComplete,
		seatHeld,
		updateRequired,
	});
	useLaunchStep("clerk", isClerkLoaded);
	useLaunchStep("convex_auth", isAuthenticated);
	useLaunchStep("context", context !== undefined);
	useLaunchStep("gate", gate !== "loading" && gate !== "(cant-reach)");
	const revealed = useLaunchRevealed();
	const navigationHeld = useNavigationHeld();
	// A root sheet can't present over a group's own sheet or modal, so the notice waits for it.
	useUpdatePrompt({
		// The update screen already says to update; the dismissible notice never joins it.
		gateLoading:
			gate === "loading" ||
			gate === "(cant-reach)" ||
			gate === "(update-required)",
		presented: isPresentedRoute(pathname),
		// The app lock's cover is beneath a sheet on iOS, so the notice waits for unlock.
		revealed: revealed && !navigationHeld,
	});
	const rootSheet = outsideSheet(useThemeColor("surface"));
	useClearWidgetWhileSignedOut(isClerkLoaded && !isSignedIn);
	useDropWordsWhileSignedOut(isClerkLoaded && !isSignedIn);
	useChatLocalData(isClerkLoaded ? (userId ?? null) : undefined);
	useLetGoOutsideApp(
		gate !== "loading" && gate !== "(protected)",
		isClerkLoaded && !isSignedIn
	);
	useLaunchLink(gate);

	// biome-ignore lint/plugin/no-unreasoned-effect: mirrors the auth guard's inputs into Sentry's user and breadcrumbs.
	useEffect(() => {
		setUser(userId ? { id: userId } : null);
		addBreadcrumb({
			category: "auth.guard",
			data: {
				accountPending,
				cantReachXolace,
				clerkLoaded: isClerkLoaded,
				clerkSignedIn: !!isSignedIn,
				convexAuthenticated: isAuthenticated,
				convexAuthLoading: isAuthLoading,
				introSeen,
				onboardingComplete: onboardingComplete ?? null,
				seatHeld,
			},
			level:
				isClerkLoaded && isSignedIn && !isAuthenticated ? "warning" : "info",
			message: `route guard → ${gate}`,
		});
	}, [
		accountPending,
		cantReachXolace,
		gate,
		introSeen,
		isAuthenticated,
		isAuthLoading,
		isClerkLoaded,
		isSignedIn,
		userId,
		onboardingComplete,
		seatHeld,
	]);
	const params = useGlobalSearchParams();
	const previousPathname = useRef<string | undefined>(undefined);

	// biome-ignore lint/plugin/no-unreasoned-effect: reports each new screen to PostHog.
	useEffect(() => {
		const screen = screenName(pathname);
		if (screen !== null && previousPathname.current !== screen) {
			posthog.screen(screen, {
				path: typeof params.path === "string" ? params.path : null,
				previous_screen: previousPathname.current ?? null,
			});
			previousPathname.current = screen;
		}
	}, [pathname, params, posthog]);

	if (gate === "loading") {
		return <LaunchHold reason="gate" />;
	}
	return (
		<>
			<ChatLocalDataGuard />
			<ReflectDraftGuard />
			{/* Not a root host: those mount after onboarding, too late for its question. */}
			{gate === "(intake)" || gate === "(protected)" ? (
				<OpeningQuestionsHost />
			) : null}
			<Stack screenOptions={ROOT_SCREEN_OPTIONS}>
				<Stack.Protected guard={isGroupOpen(gate, "(first-run)")}>
					<Stack.Screen name="(first-run)" options={NO_HEADER} />
				</Stack.Protected>
				<Stack.Protected guard={isGroupOpen(gate, "(intake)")}>
					<Stack.Screen name="(intake)" options={NO_HEADER} />
				</Stack.Protected>
				<Stack.Protected guard={isGroupOpen(gate, "(protected)")}>
					<Stack.Screen name="(protected)" options={NO_HEADER} />
				</Stack.Protected>
				<Stack.Protected guard={isGroupOpen(gate, "(cant-reach)")}>
					<Stack.Screen name="(cant-reach)" options={NO_HEADER} />
				</Stack.Protected>
				<Stack.Protected guard={isGroupOpen(gate, "(update-required)")}>
					<Stack.Screen name="(update-required)" options={NO_HEADER} />
				</Stack.Protected>
				{/* Guarded so a notice already open closes when "Update to continue" takes over. */}
				<Stack.Protected guard={gate !== "(update-required)"}>
					<Stack.Screen name="update" options={rootSheet} />
				</Stack.Protected>
				<Stack.Protected guard={TEST_BUILD}>
					<Stack.Screen name="e2e-sign-in" options={NO_HEADER} />
				</Stack.Protected>
				<Stack.Protected guard={__DEV__}>
					<Stack.Screen
						name="proto-flux"
						options={{ gestureEnabled: false, headerShown: false }}
					/>
				</Stack.Protected>
			</Stack>
		</>
	);
};

function RootLayout() {
	const fontsReady = useLaunchFonts();
	useLaunchStep("fonts", fontsReady);

	return (
		<>
			<AppStatusBar />
			{fontsReady ? (
				<RootProvider>
					<NavThemeProvider>
						<AppContent />
					</NavThemeProvider>
				</RootProvider>
			) : (
				<LaunchHold reason="fonts" />
			)}
			<LaunchCover />
		</>
	);
}

export default wrapWithSentry(ObserveRoot.wrap(RootLayout));
