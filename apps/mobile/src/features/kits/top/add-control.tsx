import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { KIT_PAGE } from "../copy";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { addControl } from "../kit-page-model";
import { askUnchecked } from "./unchecked";

const CHECK = { android: "check", ios: "checkmark" } as const;

/**
 * Add, in the top block: one tap, no dialog, except on a kit Xolace hasn't
 * checked, which asks first (#1240). Once added it reads "In your kits" and
 * opens Your kits; the maker's own kit shows neither (`addControl`). The page
 * is closed while kits are switched off, so this never shows then.
 */
export function AddControl() {
	const kit = useReadyKit();
	const control = addControl(kit);
	const { actions } = useKitPageScreen();
	const ink = useTokenColor("accent-ink");
	if (control === null) {
		return null;
	}
	if (control === "in_your_kits") {
		return (
			<PressScale
				accessibilityLabel={KIT_PAGE.add.inYourKits}
				accessibilityRole="button"
				className="h-11 flex-row items-center gap-1.5 rounded-full bg-accent-wash px-4"
				onPress={actions.viewYourKits}
				testID="kit-in-your-kits"
			>
				<Icon color={ink} name={CHECK} size={14} />
				<AppText color="accentInk" variant="callout" weight="semibold">
					{KIT_PAGE.add.inYourKits}
				</AppText>
			</PressScale>
		);
	}
	return (
		<GlassButton
			accessibilityLabel={KIT_PAGE.add.button}
			accessibilityRole="button"
			className="h-11 items-center justify-center px-8"
			fill="accent"
			onPress={kit.unchecked ? () => askUnchecked(actions.add) : actions.add}
			testID="kit-add"
		>
			<AppText color="accentForeground" variant="callout" weight="semibold">
				{KIT_PAGE.add.button}
			</AppText>
		</GlassButton>
	);
}
