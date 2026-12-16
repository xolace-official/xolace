import { type ReactNode, useEffect } from "react";
import { BackHandler, Keyboard, View } from "react-native";
import { useAppLock } from "@/features/app-lock/app-lock-data";
import { AppLockScreen } from "@/features/app-lock/app-lock-screen";
import { a11yHidden } from "@/lib/utils";

/**
 * The one place the app lock is drawn. It wraps the whole signed-in app and, while
 * locked, lays the lock screen over it: nothing beneath unmounts, so a live Talk or an
 * unsaved draft survives an unlock, and screen readers see only the lock screen.
 * A JS layer can't cover natively presented screens (form sheets, modals); #1140 moves
 * this drawing to a native-presented layer.
 */
export function AppLockCover({ children }: { children: ReactNode }) {
	const { state } = useAppLock();
	useHoldBeneath(state.covered);
	return (
		<View className="flex-1">
			<View className="flex-1" {...a11yHidden(state.covered)}>
				{children}
			</View>
			{state.covered ? (
				<View accessibilityViewIsModal className="absolute inset-0">
					<AppLockScreen />
				</View>
			) : null}
		</View>
	);
}

/** While covered, the app beneath takes no input: no Android back, no open keyboard. */
function useHoldBeneath(covered: boolean) {
	useEffect(() => {
		if (!covered) {
			return;
		}
		Keyboard.dismiss();
		const back = BackHandler.addEventListener("hardwareBackPress", () => true);
		return () => back.remove();
	}, [covered]);
}
