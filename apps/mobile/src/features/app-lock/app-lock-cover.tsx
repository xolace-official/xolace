import { StatusBar } from "expo-status-bar";
import { type ReactNode, useCallback, useEffect } from "react";
import {
	AppState,
	BackHandler,
	Keyboard,
	Modal,
	Platform,
	View,
} from "react-native";
import { FullWindowOverlay } from "react-native-screens";
import { useAppTheme } from "@/context/app-theme-context";
import { useAppLock } from "@/features/app-lock/app-lock-data";
import { AppLockScreen } from "@/features/app-lock/app-lock-screen";
import { coverLayer } from "@/features/app-lock/cover-layer";
import { a11yHidden } from "@/lib/utils";

/**
 * The one place the app lock is drawn. It wraps the whole signed-in app and, while
 * locked, lays the lock screen over it: nothing beneath unmounts, so a live Talk or an
 * unsaved draft survives an unlock, and screen readers see only the lock screen.
 */
export function AppLockCover({
	children,
	launchCoverUp,
}: {
	children: ReactNode;
	/** The launch cover is still up over the app (a cold start). */
	launchCoverUp: boolean;
}) {
	const { state } = useAppLock();
	const layer = coverLayer(state.status, launchCoverUp);
	// The lock stays until the owner confirms it's them: Android back does nothing. Kept in
	// the component, so help shown over the lock (#1139) can make back close it first.
	const onBack = useCallback(() => undefined, []);
	useBackWhile(layer === "in-tree", onBack);
	useKeyboardAway(state.covered);
	return (
		<View className="flex-1">
			<View className="flex-1" {...a11yHidden(state.covered)}>
				{children}
			</View>
			{layer === "in-tree" ? (
				<View accessibilityViewIsModal className="absolute inset-0">
					<AppLockScreen />
				</View>
			) : null}
			{layer === "window" ? (
				<CoverLayer onBack={onBack}>
					<AppLockScreen />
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
	if (Platform.OS === "ios") {
		return (
			<FullWindowOverlay unstable_accessibilityContainerViewIsModal>
				{bar}
				<View className="flex-1">{children}</View>
			</FullWindowOverlay>
		);
	}
	return (
		<Modal
			animationType="none"
			navigationBarTranslucent
			onRequestClose={onBack}
			statusBarTranslucent
			visible
		>
			{bar}
			{children}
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
