import { PIECE_SECTION_NAME_MAX_CHARS } from "@xolace/backend/shared";
import { TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { useSectionsSheet } from "./sections-data";
import {
	canDrop,
	dropPart,
	dropStyle,
	rename,
	reweigh,
	type SheetPart,
	setLines,
} from "./sections-model";
import { StyleChip } from "./style-chip";
import { WeightStepper } from "./weight-stepper";

const NAME = { flex: 1, fontSize: 17 };
const LINES = { fontSize: 16, minHeight: 44 };

/**
 * One part of the piece (#1001): its name, its length next to the others
 * with its time, its styles and, with Lyrics on, its lines. Tinted so it
 * reads on the sheet in light mode too.
 */
export function SectionCard({
	part,
	time,
	index,
}: {
	part: SheetPart;
	time: string | undefined;
	index: number;
}) {
	const { state, actions } = useSectionsSheet();
	const fg = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	const { key, name } = part;
	const sheet = state.sheet;
	return (
		<View
			className="gap-2.5 rounded-card border-continuous bg-accent-wash p-4"
			testID={`section-${index}`}
		>
			<View className="flex-row items-center gap-2">
				<TextInput
					accessibilityLabel={C.sectionsSheet.nameLabel}
					className="font-display-bold"
					editable={!state.drafting}
					maxLength={PIECE_SECTION_NAME_MAX_CHARS}
					onChangeText={(t) => actions.edit((s) => rename(s, key, t))}
					style={{ ...NAME, color: fg }}
					testID={`section-${index}-name`}
					value={name}
				/>
				<WeightStepper
					name={name}
					onChange={(w) => actions.edit((s) => reweigh(s, key, w))}
					value={part.weight}
				/>
				<AppText className="w-10 text-right" color="subtle" variant="caption">
					{time}
				</AppText>
				{sheet && canDrop(sheet) ? (
					<PressScale
						accessibilityLabel={C.sectionsSheet.removePart(name)}
						hitSlop={10}
						onPress={() => actions.edit((s) => dropPart(s, key))}
						testID={`section-${index}-remove`}
					>
						<Icon
							color={muted}
							name={{ android: "close", ios: "xmark" }}
							size={11}
						/>
					</PressScale>
				) : null}
			</View>
			{part.styles.length > 0 ? (
				<View className="flex-row flex-wrap gap-1.5">
					{part.styles.map((style) => (
						<StyleChip
							key={style}
							label={style}
							onRemove={() => actions.edit((s) => dropStyle(s, key, style))}
							small
						/>
					))}
				</View>
			) : null}
			{state.sung ? (
				<TextInput
					accessibilityLabel={C.sectionsSheet.linesLabel(part.name)}
					editable={!state.drafting}
					multiline
					onChangeText={(t) => actions.edit((s) => setLines(s, key, t))}
					placeholder={C.sectionsSheet.linesPlaceholder}
					placeholderTextColor={muted}
					style={{ ...LINES, color: fg }}
					testID={`section-${index}-lines`}
					value={part.lines ?? ""}
				/>
			) : null}
		</View>
	);
}
