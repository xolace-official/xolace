import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { ErrorRetry } from "@/components/shared/error-retry";
import { Loading } from "@/components/shared/loading";
import { ShareCare } from "../share/share-care";
import { MAKE_KIT } from "./copy";
import { MakeCare } from "./make-care";
import { useMakeKitScreen } from "./make-data";
import { Overview } from "./overview/overview";
import { Saved } from "./saved/saved";
import { StartScreen } from "./steps/start-screen";

/** Making a kit (#1191): from scratch, when it's for; Xolace's draft as four cards; then where it went. */
export function MakeKitScreen() {
	const { actions, from, share, state } = useMakeKitScreen();
	if (state.phase === "starting") {
		return (
			<View className="flex-1 bg-background">
				<StartScreen starting={state} />
				<MakeCare />
			</View>
		);
	}
	if (state.phase === "making") {
		return (
			<View className="flex-1 bg-background">
				<Overview making={state} />
				<MakeCare />
			</View>
		);
	}
	if (state.phase === "saved") {
		return (
			<View className="flex-1 bg-background">
				<Saved saved={state} />
				<ShareCare share={share} />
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
			{state.phase === "closed" ? (
				<AppText center variant="headline">
					{from === "remix" ? MAKE_KIT.closedRemix : MAKE_KIT.closed}
				</AppText>
			) : null}
			{state.phase === "too_few" ? (
				<AppText center variant="headline">
					{MAKE_KIT.tooFew}
				</AppText>
			) : null}
		</View>
	);
}
