import { View } from "react-native";
import { Footnote, SettingsCard } from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import { CtaButton } from "@/components/shared/cta-button";
import {
	WIDGET_SETUP_COPY as C,
	WIDGET_SETUP_ICONS as I,
} from "@/features/settings/widget/copy";
import { useWidgetSetupScreen } from "@/features/settings/widget/widget-setup-data";
import { playSoftPress } from "@/lib/haptics";

/** That a widget is already placed (or can't be yet), and Android's "Add to home screen". */
export function AddSection() {
	const { state, actions } = useWidgetSetupScreen();
	const { placed, pin, unsupported } = state.view;
	return (
		<>
			{unsupported ? (
				<View className="mt-7">
					<SettingsCard>
						<TileRow
							icon={I.unsupported}
							label={unsupported.title}
							last
							sub={unsupported.sub}
						/>
					</SettingsCard>
				</View>
			) : null}
			{placed ? (
				<View className="mt-7">
					<SettingsCard>
						<TileRow
							icon={I.placed}
							label={placed.title}
							last
							sub={placed.sub}
						/>
					</SettingsCard>
				</View>
			) : null}
			{pin ? (
				<View className="mt-7">
					<View className="mx-4">
						<CtaButton
							haptic={playSoftPress}
							label={C.add.button}
							onPress={actions.pin}
						/>
					</View>
					<Footnote>{C.add.note}</Footnote>
				</View>
			) : null}
		</>
	);
}
