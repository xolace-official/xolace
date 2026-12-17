import { StatusBar } from "expo-status-bar";
import { type ReactNode, useEffect, useState } from "react";
import {
	AppState,
	BackHandler,
	Keyboard,
	Modal,
	Platform,
	View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { FullWindowOverlay } from "react-native-screens";
import { createLayerBack } from "@/components/shared/layer-back";
import { LayerPortal } from "@/components/shared/layer-portal";
import { useAppTheme } from "@/context/app-theme-context";
import { useAppLock } from "@/features/app-lock/app-lock-data";
import { AppLockScreen } from "@/features/app-lock/app-lock-screen";
import { coverLayer } from "@/features/app-lock/cover-layer";
import { useLockHelp } from "@/features/app-lock/use-lock-help";
import { NO_AUTOCAPTURE } from "@/lib/no-autocapture";
import { a11yHidden } from "@/lib/utils";

const FLEX_1 = { flex: 1 };
const LOCK_PORTAL = "app-lock";

/**
 * The one place the app lock is drawn. It wraps the whole signed-in app and, while
 * locked, lays the lock screen over it: nothing beneath unmounts, so a live Talk or an
 * unsaved draft survives an unlock, and screen readers see only the lock screen.
 * Need help now swaps the lock screen for crisis help in the same layer (`lock-help.ts`),
 * never a route: the app beneath stays covered the whole time. No tap on the lock or on
 * help reaches PostHog's autocapture (`NO_AUTOCAPTURE`), so unlocks are never sent.
 */
export function AppLockCover({
	children,
	launchCoverUp,
	help,
}: {
	children: ReactNode;
	/** The launch cover is still up over the app (a cold start). */
	launchCoverUp: boolean;
	/** Crisis help, drawn in place of the lock screen; `close` goes back to it. */
	help: (close: () => void) => ReactNode;
}) {
	const { state, actions } = useAppLock();
	const layer = coverLayer(state.status, launchCoverUp);
	const lockHelp = useLockHelp(state.status);
	const { readingHelp, backFromHelp } = lockHelp;
	// The lock holds its own prompt while help is open, so a return (from calling a line)
	// doesn't put Face ID over it, and closing lands on the lock screen, not a prompt.
	const needHelp = () => {
		lockHelp.needHelp();
		actions.help(true);
	};
	const closeHelp = () => {
		lockHelp.closeHelp();
		actions.help(false);
	};
	// Android back closes help first. On the lock screen it does nothing: the lock stays
	// until the owner confirms it's them.
	const onBack = closeHelp;
	useBackWhile(layer === "in-tree", onBack);
	useKeyboardAway(state.covered);
	return (
		<View className="flex-1">
			<View className="flex-1" {...a11yHidden(state.covered)}>
				{children}
			</View>
			{layer === "in-tree" ? (
				<View
					accessibilityViewIsModal
					className="absolute inset-0"
					{...NO_AUTOCAPTURE}
				>
					<AppLockScreen onNeedHelp={needHelp} />
				</View>
			) : null}
			{layer === "window" ? (
				<CoverLayer onBack={onBack}>
					{readingHelp ? (
						help(closeHelp)
					) : (
						<AppLockScreen backFromHelp={backFromHelp} onNeedHelp={needHelp} />
					)}
				</CoverLayer>
			) : null}
		</View>
	);
}

/**
 * Above everything the app can show. On iOS that's a FullWindowOverlay, a view on the
 * window itself, which stays above the sheets and modals already open. An RN Modal can't:
 * UIKit won't present one over a sheet. But anything presented after the lock stacks above
 * the overlay, so nothing the app opens by itself while covered goes to the router: links,
 * notification taps and root hosts wait at `lib/navigation-gate` until unlock (#1140).
 * Accepted gap: a HeroUI Dialog or BottomSheet, an RN Modal or an Alert opened from code
 * while locked would draw above it too. Today all of them start from taps, which this
 * cover blocks.
 * On Android a FullWindowOverlay is a plain view, which HeroUI's portals (sheets, dialogs)
 * draw over, so it's a Modal: its own window above the app's, which takes the back button.
 * Anything meant to show while locked (crisis help) goes inside this layer, never as a route.
 * It brings what a window of its own lacks: a gesture-handler root, and a portal host, so
 * a HeroUI menu opened inside (help's country menu on Android) draws here, not beneath,
 * and takes back before the layer does.
 */
function CoverLayer({
	children,
	onBack,
}: {
	children: ReactNode;
	onBack: () => void;
}) {
	const { isDark } = useAppTheme();
	// Android copies the app's status-bar icons into the Modal's window only when it opens;
	// RN's StatusBar also sets them on that window, so the lock's icons follow the app theme.
	const bar = <StatusBar style={isDark ? "light" : "dark"} />;
	const [back] = useState(createLayerBack);
	const layer = (
		<GestureHandlerRootView style={FLEX_1}>
			<LayerPortal back={back} name={LOCK_PORTAL}>
				<View className="flex-1" {...NO_AUTOCAPTURE}>
					{children}
				</View>
			</LayerPortal>
		</GestureHandlerRootView>
	);
	if (Platform.OS === "ios") {
		return (
			<FullWindowOverlay unstable_accessibilityContainerViewIsModal>
				{bar}
				{layer}
			</FullWindowOverlay>
		);
	}
	return (
		<Modal
			animationType="none"
			navigationBarTranslucent
			onRequestClose={() => {
				if (!back.takeBack()) {
					onBack();
				}
			}}
			statusBarTranslucent
			visible
		>
			{bar}
			{layer}
		</Modal>
	);
}

/** The in-tree view has no window of its own to take Android back, so it takes it here. */
function useBackWhile(active: boolean, onBack: () => void) {
	useEffect(() => {
		if (!active) {
			return;
		}
		const back = BackHandler.addEventListener("hardwareBackPress", () => {
			onBack();
			return true;
		});
		return () => back.remove();
	}, [active, onBack]);
}

/**
 * While covered, the keyboard beneath closes: when the cover goes up, and on every return
 * to the app, since iOS keeps its keyboard window above the overlay.
 */
function useKeyboardAway(covered: boolean) {
	useEffect(() => {
		if (!covered) {
			return;
		}
		Keyboard.dismiss();
		const returns = AppState.addEventListener("change", (next) => {
			if (next === "active") {
				Keyboard.dismiss();
			}
		});
		return () => returns.remove();
	}, [covered]);
}
