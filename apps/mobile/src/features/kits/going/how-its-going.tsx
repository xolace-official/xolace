import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { HOW_ITS_GOING } from "./copy";
import { goingLines } from "./going-model";

/** On a kit of theirs others could have added (#1254): Monday's numbers, to them alone. */
export function HowItsGoing() {
	const { actions } = useKitPageScreen();
	const { howItsGoing } = useReadyKit();
	if (!howItsGoing) {
		return null;
	}
	const { remixes } = howItsGoing;
	return (
		<View
			className="mx-gutter gap-3 rounded-card border border-border bg-surface p-4"
			testID="kit-how-its-going"
		>
			<View className="gap-1">
				<AppText variant="callout" weight="semibold">
					{HOW_ITS_GOING.title}
				</AppText>
				{goingLines(howItsGoing).map((line) => (
					<AppText key={line} variant="callout">
						{line}
					</AppText>
				))}
				<AppText color="muted" variant="footnote">
					{HOW_ITS_GOING.asOf}
				</AppText>
			</View>
			{remixes.length > 0 ? (
				<View>
					<AppText color="muted" variant="footnote">
						{HOW_ITS_GOING.remixes}
					</AppText>
					{remixes.map(({ id, name }, i) => (
						<PressScale
							accessibilityLabel={name}
							accessibilityRole="link"
							className="min-h-11 justify-center"
							key={id}
							onPress={() => actions.openRemix(id)}
							testID={`kit-remix-${i}`}
						>
							<AppText color="accentInk" variant="callout" weight="semibold">
								{name}
							</AppText>
						</PressScale>
					))}
				</View>
			) : null}
		</View>
	);
}
