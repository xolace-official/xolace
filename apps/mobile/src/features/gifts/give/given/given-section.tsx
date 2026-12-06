import { ActivityIndicator, View } from "react-native";
import {
	Footnote,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import { Loading } from "@/components/shared/loading";
import { GIFTS_COPY, GIFTS_ICONS } from "../../copy";
import { useGiveScreen } from "../give-data";

const C = GIFTS_COPY.give.given;

/** Every gift the user has given, each opening the share sheet with its link again. */
export function GivenSection() {
	const { state, actions } = useGiveScreen();
	const { given } = state;
	return (
		<View className="mt-7">
			<SectionTitle>{C.title}</SectionTitle>
			{given === undefined ? (
				<Loading className="py-6">
					<ActivityIndicator />
				</Loading>
			) : null}
			{given?.length === 0 ? <Footnote>{C.empty}</Footnote> : null}
			{given?.length ? (
				<SettingsCard>
					{given.map((gift, i) => (
						<TileRow
							a11y={gift.spoken}
							icon={GIFTS_ICONS.gift}
							key={gift.id}
							label={gift.title}
							last={i === given.length - 1}
							onPress={() => actions.share(gift.id)}
							shrinkValue
							sub={gift.line}
							trail="out"
							value={gift.status}
						/>
					))}
				</SettingsCard>
			) : null}
		</View>
	);
}
