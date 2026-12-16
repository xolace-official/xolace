import type { ReactNode } from "react";
import { Pressable, Switch, TextInput, View } from "react-native";
import { Presets } from "react-native-pulsar";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColors } from "@/lib/use-token-color";
import { useCheckIn } from "../check-in-data";
import { CHECK_IN } from "../copy";
import { HELPED_NOTE_MAX } from "../use-what-helped";
import { HelpedChoices, RememberLine } from "./helped-choices";

const R = CHECK_IN.reflective;
const H = CHECK_IN.helped;
const OK_TRACK = "accent-success-ink";
const GLYPH = { flame: 15, seal: 16 } as const;
const MILESTONE = { fontSize: 14 } as const;
const SHARE = { fontSize: 14.5 } as const;
const NOD = { fontSize: 13.5 } as const;
const BUTTON = { fontSize: 16 } as const;

export function ReflectiveStep({
	answer,
	offer,
}: {
	answer: "lighter" | "processed";
	offer?: ReactNode;
}) {
	const { state, actions } = useCheckIn();
	const [emberInk, ember] = useTokenColors(["ember-ink", "ember"]);
	const copy = R[answer];
	// What helped? from their memory (#1109): with tools to pick, their own
	// words wait for Something else…; once sent, they stay as they were.
	const { view, elseOpen, told } = state.helped;
	const noteShown = !view || view.tools.length === 0 || elseOpen || told;
	const unsent = view !== null && !told && state.note.trim().length > 0;
	let label: string = R.done;
	if (state.saving) {
		label = R.saving;
	} else if (unsent) {
		label = H.save;
	}
	return (
		<>
			{answer === "processed" ? (
				<View className="flex-row items-center gap-2 rounded-[16px] bg-ember-wash px-3.5 py-2.5">
					<Icon
						color={emberInk ?? ""}
						name={{ android: "verified", ios: "checkmark.seal.fill" }}
						size={GLYPH.seal}
					/>
					<AppText
						className="flex-1"
						color="emberInk"
						style={MILESTONE}
						variant="callout"
						weight="semibold"
					>
						{R.milestone}
					</AppText>
				</View>
			) : null}
			<HelpedChoices />
			{noteShown ? (
				<TextInput
					accessibilityLabel={copy.a11y}
					className="min-h-28 rounded-tile bg-surface-secondary px-4 py-3.5 font-normal text-[15.5px] text-foreground leading-[21.7px]"
					editable={!(state.saving || told)}
					maxLength={view ? HELPED_NOTE_MAX : undefined}
					multiline
					onChangeText={actions.setNote}
					placeholder={copy.placeholder}
					placeholderTextColorClassName="accent-subtle"
					testID="check-in-note"
					textAlignVertical="top"
					value={state.note}
				/>
			) : null}
			{view?.kept ? (
				<RememberLine
					onUndo={actions.forgetHelped}
					testID="check-in-helped-kept"
					text={H.kept(view.kept.name)}
					undoID="check-in-helped-kept-undo"
				/>
			) : null}
			{state.careful || !noteShown || told ? null : (
				<Pressable
					accessibilityLabel={R.share}
					accessibilityRole="switch"
					accessibilityState={{ checked: state.share }}
					className="min-h-11 flex-row items-center gap-3 px-0.5"
					onPress={() => {
						Presets.System.selection();
						actions.setShare(!state.share);
					}}
					testID="check-in-share"
				>
					<AppText className="flex-1" style={SHARE} variant="callout">
						{R.share}
					</AppText>
					<View
						importantForAccessibility="no-hide-descendants"
						pointerEvents="none"
					>
						<Switch
							ios_backgroundColorClassName="accent-foreground/16"
							trackColorOffClassName="accent-foreground/16"
							trackColorOnClassName={OK_TRACK}
							value={state.share}
						/>
					</View>
				</Pressable>
			)}
			{state.nod ? (
				<View className="flex-row items-center gap-[7px]">
					<Icon
						color={ember ?? ""}
						name={{ android: "local_fire_department", ios: "flame.fill" }}
						size={GLYPH.flame}
					/>
					<AppText
						className="shrink"
						color="emberInk"
						style={NOD}
						variant="detail"
						weight="semibold"
					>
						{state.nod}
					</AppText>
				</View>
			) : null}
			{offer}
			<View className="flex-row gap-2.5">
				<PressScale
					className="h-13.5 flex-1 items-center justify-center rounded-full bg-surface-secondary"
					disabled={state.saving}
					haptic={Presets.System.selection}
					onPress={actions.close}
					testID="check-in-skip"
				>
					<AppText
						adjustsFontSizeToFit
						className="px-3"
						numberOfLines={1}
						style={BUTTON}
						variant="body"
						weight="medium"
					>
						{R.skip}
					</AppText>
				</PressScale>
				<GlassButton
					accessibilityState={{ busy: state.saving || state.helped.busy }}
					className="h-13.5 flex-[1.4] items-center justify-center rounded-full"
					disabled={state.saving || state.helped.busy}
					haptic={Presets.System.selection}
					onPress={actions.done}
					testID={unsent ? "check-in-helped-submit" : "check-in-done"}
				>
					<AppText
						color="background"
						style={BUTTON}
						variant="body"
						weight="semibold"
					>
						{label}
					</AppText>
				</GlassButton>
			</View>
		</>
	);
}
