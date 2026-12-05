import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { canDraft } from "../pieces-model";
import { SectionCard } from "./section-card";
import { useSectionsSheet } from "./sections-data";
import { canAdd, dropStyle, partTimes, type SheetPlan } from "./sections-model";
import { StyleChip } from "./style-chip";

const DISABLED_OPACITY = 0.4;

/**
 * A drafted plan on the sheet (#1001): the whole piece's styles, the
 * parts, Add a section, and Draft again or Clear sections. Draft again
 * waits for a connection (#1009).
 */
export function SheetPlanView({ sheet }: { sheet: SheetPlan }) {
	const { state, actions } = useSectionsSheet();
	const fg = useTokenColor("foreground");
	const times = partTimes(sheet, state.lengthS);
	return (
		<View className="gap-3">
			<AppText color="subtle" variant="footnote" weight="semibold">
				{C.sectionsSheet.whole}
			</AppText>
			<View className="flex-row flex-wrap gap-2">
				{sheet.styles.map((style) => (
					<StyleChip
						key={style}
						label={style}
						onRemove={() => actions.edit((s) => dropStyle(s, null, style))}
					/>
				))}
			</View>
			{state.sung ? null : (
				<AppText
					color="subtle"
					testID="sections-instrumental"
					variant="caption"
				>
					{C.sectionsSheet.instrumental}
				</AppText>
			)}
			{sheet.sections.map((part, i) => (
				<SectionCard index={i} key={part.key} part={part} time={times[i]} />
			))}
			{canAdd(sheet) ? (
				<PressScale
					className="flex-row items-center justify-center gap-1.5 rounded-full border border-separator py-3"
					onPress={actions.addPart}
					testID="sections-add"
				>
					<Icon
						color={fg}
						name={{ android: "add", ios: "plus" }}
						size={12}
						weight="semibold"
					/>
					<AppText variant="callout" weight="semibold">
						{C.sectionsSheet.addPart}
					</AppText>
				</PressScale>
			) : null}
			{state.sung ? (
				<AppText color="subtle" variant="caption">
					{C.sectionsSheet.privacy}
				</AppText>
			) : null}
			<View className="flex-row justify-center gap-6 pt-1">
				<PressScale
					// Drafting needs Xolace; the plan's edits don't (#1009).
					accessibilityHint={
						state.reach === "reachable" ? undefined : C.offline.needsConnection
					}
					disabled={!(canDraft(state) && state.description)}
					onPress={actions.draft}
					style={
						state.reach === "reachable"
							? undefined
							: { opacity: DISABLED_OPACITY }
					}
					testID="sections-draft-again"
				>
					<AppText color="accent" variant="footnote" weight="semibold">
						{state.drafting ? C.draft.drafting : C.sectionsSheet.draftAgain}
					</AppText>
				</PressScale>
				<PressScale
					disabled={state.drafting}
					onPress={actions.clear}
					testID="sections-clear"
				>
					<AppText color="muted" variant="footnote" weight="semibold">
						{C.sectionsSheet.clear}
					</AppText>
				</PressScale>
			</View>
		</View>
	);
}
