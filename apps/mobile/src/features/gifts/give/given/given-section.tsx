import { Fragment } from "react";
import { ActivityIndicator, View } from "react-native";
import {
	Footnote,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { SheetButton } from "@/components/settings-kit/sheet-button";
import { TileRow } from "@/components/settings-kit/tile-row";
import { AppText } from "@/components/shared/app-text";
import { Loading } from "@/components/shared/loading";
import { GIFTS_COPY, GIFTS_ICONS } from "../../copy";
import { useGiveScreen } from "../give-data";

const C = GIFTS_COPY.give;

/** Every gift the user has given; one opens in place with its link, Share and Copy. */
export function GivenSection() {
	const { state, actions } = useGiveScreen();
	const { given, picked } = state;
	return (
		<View className="mt-7">
			<SectionTitle>{C.given.title}</SectionTitle>
			{given === undefined ? (
				<Loading className="py-6">
					<ActivityIndicator />
				</Loading>
			) : null}
			{given?.length === 0 ? <Footnote>{C.given.empty}</Footnote> : null}
			{given?.length ? (
				<SettingsCard>
					{given.map((gift, i) => {
						const open = picked?.id === gift.id ? picked : null;
						return (
							<Fragment key={gift.id}>
								<TileRow
									a11y={gift.spoken}
									icon={GIFTS_ICONS.gift}
									label={gift.title}
									last={i === given.length - 1 && !open}
									onPress={() => actions.show(gift.id)}
									shrinkValue
									sub={gift.line}
									value={gift.status}
								/>
								{open ? (
									<View
										accessibilityLiveRegion="polite"
										className="gap-2.5 px-4 pt-1 pb-4"
									>
										<AppText
											className="text-center text-foreground/60"
											selectable
											variant="footnote"
										>
											{open.link}
										</AppText>
										<SheetButton
											label={C.ready.share}
											onPress={() => actions.share(open.id)}
											primary
										/>
										<SheetButton
											label={C.ready.copy}
											onPress={() => actions.copyCode(open.id)}
										/>
									</View>
								) : null}
							</Fragment>
						);
					})}
				</SettingsCard>
			) : null}
		</View>
	);
}
