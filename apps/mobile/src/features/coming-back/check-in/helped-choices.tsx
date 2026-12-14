import { Pressable, View } from "react-native";
import { Presets } from "react-native-pulsar";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { useCheckIn } from "../check-in-data";
import { CHECK_IN } from "../copy";
import { sentence } from "../next-step-model";

const H = CHECK_IN.helped;
const CHIP = { fontSize: 15 } as const;
const LINE = { fontSize: 14 } as const;
const GLYPH = 14;

/**
 * What helped?'s choices (#1109): their own tools, one tap each, and
 * Something else… for their words. Once a pick lands on the server, the
 * line that says what Xolace keeps, with Undo.
 */
export function HelpedChoices() {
	const { state, actions } = useCheckIn();
	const { view, busy, elseOpen } = state.helped;
	if (!view || view.tools.length === 0) {
		return null;
	}
	const picked = view.picked;
	return (
		<>
			<View className="flex-row flex-wrap gap-2">
				{view.tools.map((tool, i) => {
					const on = picked?.id === tool.id;
					return (
						<Chip
							a11y={H.a11yTool(sentence(tool.name))}
							disabled={busy || (picked !== undefined && !on)}
							key={tool.id}
							label={sentence(tool.name)}
							on={on}
							onPress={() => actions.pickHelped(tool.id)}
							testID={`check-in-helped-tool-${i}`}
						/>
					);
				})}
				{view.told ? null : (
					<Chip
						a11y={H.else}
						disabled={busy}
						label={H.else}
						on={elseOpen}
						onPress={actions.openElse}
						testID="check-in-helped-else"
					/>
				)}
			</View>
			{picked ? (
				<RememberLine
					onUndo={actions.undoHelped}
					testID="check-in-helped-line"
					text={H.picked(picked.name)}
					undoID="check-in-helped-undo"
				/>
			) : null}
		</>
	);
}

function Chip({
	label,
	a11y,
	on,
	disabled,
	onPress,
	testID,
}: {
	label: string;
	a11y: string;
	on: boolean;
	disabled: boolean;
	onPress: () => void;
	testID: string;
}) {
	const ink = useTokenColor("ember-ink");
	return (
		<PressScale
			accessibilityLabel={a11y}
			accessibilityRole="button"
			accessibilityState={{ disabled, selected: on }}
			className={cn(
				"min-h-11 flex-row items-center gap-1.5 rounded-full px-4",
				on ? "bg-ember-wash" : "bg-surface-secondary",
				disabled && !on && "opacity-50"
			)}
			disabled={disabled}
			haptic={Presets.System.selection}
			onPress={onPress}
			testID={testID}
		>
			{on ? (
				<Icon
					color={ink ?? ""}
					name={{ android: "check", ios: "checkmark" }}
					size={GLYPH}
				/>
			) : null}
			<AppText
				color={on ? "emberInk" : undefined}
				style={CHIP}
				variant="callout"
				weight="medium"
			>
				{label}
			</AppText>
		</PressScale>
	);
}

/** "I'll remember that…", with its Undo: shown once the server has it. */
export function RememberLine({
	text,
	onUndo,
	testID,
	undoID,
}: {
	text: string;
	onUndo: () => void;
	testID: string;
	undoID: string;
}) {
	const { state } = useCheckIn();
	const ink = useTokenColor("ember-ink");
	return (
		<View
			accessibilityLiveRegion="polite"
			className="flex-row items-center gap-2 rounded-[16px] bg-ember-wash py-1 pr-1 pl-3.5"
			testID={testID}
		>
			<Icon
				color={ink ?? ""}
				name={{ android: "bookmark", ios: "bookmark.fill" }}
				size={GLYPH}
			/>
			<AppText
				className="flex-1 py-1.5"
				color="emberInk"
				style={LINE}
				variant="callout"
				weight="semibold"
			>
				{text}
			</AppText>
			<Pressable
				accessibilityLabel={H.undoA11y}
				accessibilityRole="button"
				className="min-h-11 justify-center px-3"
				disabled={state.helped.busy}
				onPress={() => {
					Presets.System.selection();
					onUndo();
				}}
				testID={undoID}
			>
				<AppText color="emberInk" style={LINE} variant="callout" weight="bold">
					{H.undo}
				</AppText>
			</Pressable>
		</View>
	);
}
