import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ErrorRetry } from "@/components/shared/error-retry";
import { Loading } from "@/components/shared/loading";
import { MAKE_KIT } from "./copy";
import { useMakeKitScreen } from "./make-data";
import { Overview } from "./overview/overview";
import { Saved } from "./saved/saved";

/** Making a kit (#1191): Xolace's draft as four cards, then where it went. */
export function MakeKitScreen() {
	const { actions, state } = useMakeKitScreen();
	if (state.phase === "making") {
		return (
			<View className="flex-1 bg-background">
				<Overview making={state} />
			</View>
		);
	}
	if (state.phase === "saved") {
		return (
			<View className="flex-1 bg-background">
				<Saved saved={state} />
			</View>
		);
	}
	return (
		<View className="flex-1 items-center justify-center gap-4 bg-background px-10">
			{state.phase === "drafting" ? (
				<Loading>
					<ActivityIndicator accessibilityLabel={MAKE_KIT.drafting} />
					<AppText center color="muted" variant="callout">
						{MAKE_KIT.drafting}
					</AppText>
				</Loading>
			) : null}
			{state.phase === "failed" ? (
				<ErrorRetry
					message={MAKE_KIT.failed}
					onRetry={actions.retry}
					retryLabel={MAKE_KIT.retry}
				/>
			) : null}
			{state.phase === "closed" || state.phase === "too_few" ? (
				<AppText center variant="headline">
					{state.phase === "closed" ? MAKE_KIT.closed : MAKE_KIT.tooFew}
				</AppText>
			) : null}
		</View>
	);
}
