import { ActivityIndicator, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Loading } from "@/components/shared/loading";
import { PressScale } from "@/components/shared/press-scale";
import { KIT_PAGE, KIT_TIMER } from "../copy";
import { useKitTimerScreen } from "./timer-data";
import { clockText } from "./timer-model";

/** A kit's timer item, full screen: the time left, then that it's done. */
export function KitTimerScreen() {
	const { actions, state } = useKitTimerScreen();
	const insets = useSafeAreaInsets();
	if (state.phase === "closed") {
		return <KitTimerGone onClose={actions.close} />;
	}
	if (state.phase === "loading") {
		return (
			<View className="flex-1 items-center justify-center bg-background px-gutter">
				<Loading>
					<ActivityIndicator />
				</Loading>
			</View>
		);
	}
	return (
		<View
			className="flex-1 justify-between bg-background px-gutter"
			style={{ paddingBottom: insets.bottom + 16, paddingTop: insets.top + 24 }}
		>
			<AppText center color="muted" variant="callout">
				{state.name}
			</AppText>
			<View className="items-center gap-6">
				{state.done ? (
					<>
						<AppText
							accessibilityLiveRegion="polite"
							accessibilityRole="header"
							center
							testID="kit-timer-done"
							variant="display"
						>
							{KIT_TIMER.done}
						</AppText>
						<AppText center color="muted" variant="body">
							{KIT_TIMER.doneLine}
						</AppText>
					</>
				) : (
					<>
						<AppText
							accessibilityLabel={`${clockText(state.leftMs)} ${KIT_TIMER.left}`}
							center
							className="tabular-nums"
							testID="kit-timer-clock"
							variant="display"
						>
							{clockText(state.leftMs)}
						</AppText>
						<View className="h-1 w-48 overflow-hidden rounded-full bg-border">
							<View
								className="h-full rounded-full bg-accent"
								style={{ width: `${Math.round(state.progress * 100)}%` }}
							/>
						</View>
					</>
				)}
			</View>
			{state.done ? (
				<CtaButton label={KIT_TIMER.finish} onPress={actions.close} />
			) : (
				<PressScale
					accessibilityLabel={KIT_TIMER.close}
					accessibilityRole="button"
					className="items-center py-3"
					onPress={actions.close}
					testID="kit-timer-stop"
				>
					<AppText color="muted" variant="callout" weight="semibold">
						{KIT_TIMER.close}
					</AppText>
				</PressScale>
			)}
		</View>
	);
}

/** A timer with nothing to run: kits switched off, or no timer item of theirs. */
export function KitTimerGone({ onClose }: { onClose: () => void }) {
	const insets = useSafeAreaInsets();
	return (
		<View
			className="flex-1 justify-between bg-background px-gutter"
			style={{ paddingBottom: insets.bottom + 16, paddingTop: insets.top + 24 }}
		>
			<View />
			<AppText center variant="body">
				{KIT_PAGE.closed}
			</AppText>
			<CtaButton label={KIT_TIMER.finish} onPress={onClose} />
		</View>
	);
}
