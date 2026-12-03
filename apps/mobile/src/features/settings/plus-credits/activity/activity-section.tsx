import { View } from "react-native";
import {
	Footnote,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import { PLUS_CREDITS_COPY as C } from "../copy";
import { LoadingRow } from "../loading-row";
import { usePlusCreditsScreen } from "../plus-credits-data";

/** The latest talks, pieces, packs, refills, refunds and goodwill grants; a piece opens. */
export function ActivitySection() {
	const { state, actions } = usePlusCreditsScreen();
	const { activity } = state;
	return (
		<View className="mt-7">
			<SectionTitle>{C.activity.title}</SectionTitle>
			{activity.kind === "empty" ? (
				<Footnote className="pt-0">{activity.line}</Footnote>
			) : (
				<SettingsCard>
					{activity.kind === "loading" ? <LoadingRow /> : null}
					{activity.kind === "list"
						? activity.rows.map(({ pieceId, ...row }, i) => (
								<TileRow
									a11y={row.a11y}
									key={row.id}
									label={row.label}
									last={i === activity.rows.length - 1}
									onPress={
										pieceId ? () => actions.openPiece(pieceId) : undefined
									}
									shrinkValue
									sub={row.minutes ?? undefined}
									value={row.when}
								/>
							))
						: null}
				</SettingsCard>
			)}
		</View>
	);
}
