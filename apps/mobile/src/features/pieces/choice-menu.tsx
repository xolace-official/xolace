import { Presets } from "react-native-pulsar";
import { AppMenu } from "@/components/shared/app-menu";
import { PressScale } from "@/components/shared/press-scale";
import { type ChoiceMenuProps, TriggerFace } from "./choice-face";

/**
 * A trigger that opens a menu of choices: on Android the trigger as drawn,
 * opening a HeroUI menu above it (the composer sits at the bottom).
 */
export function ChoiceMenu<T extends string>({
	choices,
	onPick,
	disabled,
	label,
	menuHint,
	offHint,
	testID,
	haptic,
	children,
}: ChoiceMenuProps<T>) {
	return (
		<AppMenu
			align="start"
			isDisabled={disabled}
			items={choices.map((c) => ({ key: c.id, label: c.label }))}
			onPick={(id) => {
				Presets.System.selection();
				onPick(id);
			}}
			placement="top"
		>
			<PressScale
				accessibilityHint={offHint ?? menuHint}
				accessibilityLabel={label}
				accessibilityState={{ disabled }}
				disabled={disabled}
				haptic={haptic}
				testID={testID}
			>
				<TriggerFace>{children}</TriggerFace>
			</PressScale>
		</AppMenu>
	);
}
