import { type ReactNode, useEffect } from "react";
import { Keyboard, Modal, Platform, View } from "react-native";
import { FullWindowOverlay } from "react-native-screens";
import { useAppLock } from "@/features/app-lock/app-lock-data";
import { AppLockScreen } from "@/features/app-lock/app-lock-screen";
import { a11yHidden } from "@/lib/utils";

/**
 * The one place the app lock is drawn. It wraps the whole signed-in app and, while
 * locked, lays the lock screen over it: nothing beneath unmounts, so a live Talk or an
 * unsaved draft survives an unlock, and screen readers see only the lock screen.
 */
export function AppLockCover({ children }: { children: ReactNode }) {
	const { state } = useAppLock();
	useHoldBeneath(state.covered);
	return (
		<View className="flex-1">
			<View className="flex-1" {...a11yHidden(state.covered)}>
				{children}
			</View>
			{state.status === "loading" ? (
				// A cold start's setting read: in the tree, so the launch cover stays above it.
				<View accessibilityViewIsModal className="absolute inset-0">
					<AppLockScreen />
				</View>
			) : null}
			{state.status === "locked" ? (
				<CoverLayer>
					<AppLockScreen />
				</CoverLayer>
			) : null}
		</View>
	);
}

/**
 * Above everything the app can show. On iOS that's a FullWindowOverlay: a view on the
 * window itself, which UIKit keeps above sheets and modals presented before it and puts
 * those presented after it (a deep link, a root host's `router.push`) beneath it, so
 * they're waiting once unlocked. An RN Modal can't: UIKit won't present it over a sheet.
 * On Android a FullWindowOverlay is a plain view, which HeroUI's portals (sheets, dialogs)
 * draw over, so it's a Modal: its own window above the app's, which takes the back button.
 * Anything meant to show while locked (crisis help) goes inside this layer, never as a route.
 */
function CoverLayer({ children }: { children: ReactNode }) {
	if (Platform.OS === "ios") {
		return (
			<FullWindowOverlay unstable_accessibilityContainerViewIsModal>
				<View className="flex-1">{children}</View>
			</FullWindowOverlay>
		);
	}
	return (
		<Modal
			animationType="none"
			navigationBarTranslucent
			onRequestClose={ignoreBack}
			statusBarTranslucent
			visible
		>
			{children}
		</Modal>
	);
}

/** The lock stays until the owner confirms it's them: Android back does nothing. */
const ignoreBack = () => undefined;

/** While covered, the keyboard beneath closes. Toasts are held by the data hook. */
function useHoldBeneath(covered: boolean) {
	useEffect(() => {
		if (covered) {
			Keyboard.dismiss();
		}
	}, [covered]);
}
