import { View } from "react-native";
import {
	Footnote,
	SectionTitle,
	SettingsCard,
} from "@/components/settings-kit/parts";
import { TileRow } from "@/components/settings-kit/tile-row";
import { AppText } from "@/components/shared/app-text";
import { WIDGET_SETUP_COPY as C } from "@/features/settings/widget/copy";
import { useWidgetSetupScreen } from "@/features/settings/widget/widget-setup-data";
import { a11yHidden } from "@/lib/utils";

/** The numbered steps for adding the widget by hand, one card per place. */
export function StepGroups() {
	const { view } = useWidgetSetupScreen().state;
	return view.groups.map((group, g) => (
		<View className="mt-7" key={group.id}>
			<SectionTitle>{group.title}</SectionTitle>
			<SettingsCard>
				{group.steps.map((step, i) => (
					<TileRow
						a11y={C.steps.step(i + 1, step)}
						key={step}
						label={step}
						last={i === group.steps.length - 1}
						mark={
							<AppText
								{...a11yHidden(true)}
								className="text-[15px] text-accent leading-5"
								variant="body"
								weight="semibold"
							>
								{String(i + 1)}
							</AppText>
						}
					/>
				))}
			</SettingsCard>
			{g === 0 && view.pinnedNote ? (
				<Footnote>{view.pinnedNote}</Footnote>
			) : null}
		</View>
	));
}
