import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { lengthLabel } from "../pieces-model";
import { useSectionsSheet } from "./sections-data";

const BUTTON = "h-11 w-11 items-center justify-center";

/** ✕, the title and ✓ (#1001): ✓ keeps the plan, ✕ leaves the composer's as it was. */
export function SheetHeader() {
	const { state, actions } = useSectionsSheet();
	const fg = useTokenColor("foreground");
	const page = useTokenColor("background");
	return (
		<View className="flex-row items-center justify-between bg-surface px-4 pt-5 pb-3">
			<GlassButton
				accessibilityLabel={C.sectionsSheet.close}
				className={BUTTON}
				fill="secondary"
				onPress={actions.close}
				testID="sections-close"
			>
				<Icon
					color={fg}
					name={{ android: "close", ios: "xmark" }}
					size={15}
					weight="semibold"
				/>
			</GlassButton>
			<View className="items-center">
				<AppText variant="headline" weight="bold">
					{C.sections}
				</AppText>
				<AppText color="subtle" variant="caption">
					{C.sectionsSheet.subtitle(lengthLabel(state.lengthS), state.sung)}
				</AppText>
			</View>
			<GlassButton
				accessibilityLabel={C.sectionsSheet.keep}
				className={BUTTON}
				disabled={state.drafting}
				onPress={actions.keep}
				testID="sections-keep"
			>
				<Icon
					color={page}
					name={{ android: "check", ios: "checkmark" }}
					size={16}
					weight="bold"
				/>
			</GlassButton>
		</View>
	);
}
