import { KIT_LIMITS } from "@xolace/backend/shared";
import { TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { useScheme } from "@/design/scheme";
import { BODY_MAX_SCALE } from "@/design/type";
import { cn } from "@/lib/cn";
import { MAKE_KIT } from "../../make/copy";
import { KIT_SUBMIT } from "../copy";
import { useKitForShelf, useSubmitScreen } from "../submit-data";

const COPY = KIT_SUBMIT.credit;

/** One campus at most; tapping the picked one again shows none. */
function Campus() {
	const { actions } = useSubmitScreen();
	const { campus, start } = useKitForShelf();
	return (
		<View className="gap-2">
			<View className="flex-row items-baseline justify-between px-1">
				<AppText variant="footnote" weight="semibold">
					{COPY.campus}
				</AppText>
				<AppText color="subtle" variant="caption">
					{MAKE_KIT.item.optional}
				</AppText>
			</View>
			<View className="flex-row flex-wrap gap-2">
				{start.campuses.map((name, i) => {
					const on = name === campus;
					return (
						<PressScale
							accessibilityLabel={name}
							accessibilityRole="checkbox"
							accessibilityState={{ checked: on }}
							className={cn(
								"rounded-full px-4 py-2.5",
								on ? "bg-accent-wash" : "bg-surface-secondary"
							)}
							key={name}
							onPress={() => actions.setCampus(on ? null : name)}
							testID={`kit-submit-campus-${i}`}
						>
							<AppText
								color={on ? "accentInk" : "foreground"}
								variant="callout"
								weight={on ? "semibold" : undefined}
							>
								{name}
							</AppText>
						</PressScale>
					);
				})}
			</View>
			<AppText className="px-1" color="muted" variant="caption">
				{COPY.campusHint}
			</AppText>
		</View>
	);
}

/** Who made it, as the shelf will say: a first name, and a campus if they like. */
export function CreditFields() {
	const { actions } = useSubmitScreen();
	const { firstName } = useKitForShelf();
	const scheme = useScheme();
	return (
		<View className="gap-5">
			<View className="gap-1.5">
				<AppText className="px-1" variant="footnote" weight="semibold">
					{COPY.name}
				</AppText>
				<View className="min-h-13 justify-center rounded-row border border-separator bg-surface px-4 py-3">
					<TextInput
						accessibilityHint={COPY.nameHint}
						accessibilityLabel={COPY.name}
						autoCapitalize="words"
						autoComplete="given-name"
						autoCorrect={false}
						className="py-0 font-normal text-[17px] text-foreground"
						keyboardAppearance={scheme}
						maxFontSizeMultiplier={BODY_MAX_SCALE}
						maxLength={KIT_LIMITS.firstNameMaxChars}
						onChangeText={actions.setFirstName}
						placeholder={COPY.nameExample}
						placeholderTextColorClassName="accent-subtle"
						returnKeyType="done"
						testID="kit-submit-name"
						value={firstName}
					/>
				</View>
				<AppText className="px-1" color="muted" variant="caption">
					{COPY.nameHint}
				</AppText>
			</View>
			<Campus />
		</View>
	);
}
