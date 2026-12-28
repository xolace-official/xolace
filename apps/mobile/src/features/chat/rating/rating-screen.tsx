import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Loading } from "@/components/shared/loading";
import { FooterButton } from "../asking/footer-button";
import { COPY } from "../copy";
import { PersonAvatar } from "../person-avatar";
import { Quiet, SheetBody } from "../small-sheet";
import { RATING } from "./copy";
import { type RatingScreenData, useRatingScreen } from "./rating-data";
import { Stars } from "./stars";

const FACE = 72;

/** Over a chat: how talking with its Xolacer was, in stars. */
export function RatingScreen() {
	const { actions, state } = useRatingScreen();
	if (state.phase === "ready") {
		return <Ready {...state} />;
	}
	return (
		<SheetBody>
			{state.phase === "gone" ? (
				<View className="gap-4">
					<AppText accessibilityRole="header" center variant="headline">
						{RATING.cant}
					</AppText>
					<Quiet
						label={RATING.close}
						onPress={actions.close}
						testID="rating-close"
					/>
				</View>
			) : (
				<View className="items-center py-10">
					<Loading>
						<ActivityIndicator accessibilityLabel={COPY.loading} />
					</Loading>
				</View>
			)}
		</SheetBody>
	);
}

function Ready({
	avatarUrl,
	changes,
	name,
	needs,
	sending,
	stars,
}: Extract<RatingScreenData["state"], { phase: "ready" }>) {
	const { actions } = useRatingScreen();
	return (
		<SheetBody>
			<View className="items-center gap-4">
				<PersonAvatar name={name} photoUrl={avatarUrl} size={FACE} />
				<View className="gap-2">
					<AppText accessibilityRole="header" center variant="headline">
						{RATING.title(name)}
					</AppText>
					<AppText center color="muted" variant="footnote">
						{RATING.privacy}
					</AppText>
				</View>
			</View>
			<Stars disabled={sending} onChoose={actions.choose} stars={stars} />
			<View className="gap-1">
				<FooterButton
					busy={sending}
					disabled={stars === undefined}
					label={changes ? RATING.update : RATING.send}
					needs={needs}
					onPress={actions.send}
					testID="rating-send"
				/>
				{needs ? (
					<AppText center color="muted" variant="footnote">
						{needs}
					</AppText>
				) : null}
				<Quiet
					label={changes ? RATING.cancel : RATING.notNow}
					onPress={actions.close}
					testID="rating-close"
				/>
			</View>
		</SheetBody>
	);
}
