import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import type { Refusal } from "./ask-model";
import { ASKING } from "./copy";

type Way = NonNullable<Refusal["way"]>;

/** Why they can't ask, and the one thing they can do instead. */
export function RefusalNote({
	onWay,
	refusal: { body, title, way },
}: {
	onWay: (way: Way) => void;
	refusal: Refusal;
}) {
	return (
		<View className="gap-3">
			<View accessible className="gap-1">
				<AppText variant="callout" weight="semibold">
					{title}
				</AppText>
				<AppText color="muted" variant="footnote">
					{body}
				</AppText>
			</View>
			{way ? (
				<GlassButton
					className="min-h-11 items-center justify-center px-5 py-2"
					fill="secondary"
					onPress={() => onWay(way)}
					testID={`asking-way-${way}`}
				>
					<AppText center variant="callout" weight="semibold">
						{ASKING.refused.ways[way]}
					</AppText>
				</GlassButton>
			) : null}
		</View>
	);
}
