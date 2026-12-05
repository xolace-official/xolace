import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { canDraft } from "../pieces-model";
import { useSectionsSheet } from "./sections-data";

const DISABLED_OPACITY = 0.4;

/** No plan yet (#1001): what drafting does, and the free draft, once there's a description. */
export function SheetEmpty() {
	const { state, actions } = useSectionsSheet();
	const fg = useTokenColor("foreground");
	const disabled = !(canDraft(state) && state.description);
	// The root strip hides under a sheet, so the sheet says why (#1009).
	const offline = state.reach !== "reachable";
	return (
		<View className="items-center gap-3 pt-10">
			<AppText center color="muted" variant="callout">
				{C.sectionsSheet.empty}
			</AppText>
			<PressScale
				accessibilityState={{ disabled }}
				className="flex-row items-center gap-2 rounded-full bg-accent-wash px-5 py-3"
				disabled={disabled}
				onPress={actions.draft}
				style={
					disabled && !state.drafting
						? { opacity: DISABLED_OPACITY }
						: undefined
				}
				testID="sections-draft"
			>
				{state.drafting ? (
					<ActivityIndicator color={fg} />
				) : (
					<Icon
						color={fg}
						name={{ android: "auto_awesome", ios: "sparkles" }}
						size={15}
					/>
				)}
				<AppText variant="callout" weight="semibold">
					{state.drafting ? C.sectionsSheet.drafting : C.sectionsSheet.draft}
				</AppText>
			</PressScale>
			{offline ? (
				<AppText color="subtle" testID="sections-offline" variant="caption">
					{C.offline.needsConnection}
				</AppText>
			) : null}
			{state.description || offline ? null : (
				<AppText color="subtle" variant="caption">
					{C.sectionsSheet.needWords}
				</AppText>
			)}
		</View>
	);
}
