import { MEMORY_CORRECTION_MAX_CHARS } from "@xolace/backend/shared";
import { TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { useRememberScreen } from "@/features/remember/remember-data";
import type { Row } from "@/features/remember/remember-model";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";

function Action({
	label,
	onPress,
	testID,
	tone = "plain",
	disabled = false,
}: {
	label: string;
	onPress: () => void;
	testID: string;
	tone?: "plain" | "accent" | "danger";
	disabled?: boolean;
}) {
	return (
		<PressScale
			accessibilityRole="button"
			accessibilityState={{ disabled }}
			className={cn(
				"h-9 justify-center rounded-[18px] px-3.5",
				tone === "accent" ? "bg-accent-wash" : "bg-foreground/6",
				disabled && "opacity-50"
			)}
			disabled={disabled}
			haptic={playSoftPress}
			onPress={onPress}
			testID={testID}
		>
			<AppText
				className={cn(
					"text-[14px]",
					tone === "danger" && "text-danger",
					tone === "accent" && "text-accent"
				)}
				variant="callout"
				weight="semibold"
			>
				{label}
			</AppText>
		</PressScale>
	);
}

/** A tapped row's actions: check a guess, correct it in their words, or forget it. */
export function ItemActions({ row }: { row: Row }) {
	const { state, actions } = useRememberScreen();
	const muted = useTokenColor("muted");
	const foreground = useTokenColor("foreground");
	if (state.editing === row.id) {
		return (
			<View className="gap-2.5 px-4 pb-3.5">
				<TextInput
					accessibilityLabel={C.a11y.correctField}
					autoFocus
					className="rounded-row bg-foreground/6 px-3 py-2.5 text-[16px]"
					maxLength={MEMORY_CORRECTION_MAX_CHARS}
					multiline
					onChangeText={actions.setDraft}
					placeholderTextColor={muted}
					style={{ color: foreground }}
					testID="remember-correct-field"
					value={state.draft}
				/>
				<View className="flex-row gap-2">
					<Action
						disabled={state.busy || state.draft.trim().length === 0}
						label={C.actions.save}
						onPress={actions.saveCorrect}
						testID="remember-correct-save"
						tone="accent"
					/>
					<Action
						label={C.actions.cancel}
						onPress={actions.cancelCorrect}
						testID="remember-correct-cancel"
					/>
				</View>
			</View>
		);
	}
	return (
		<View className="flex-row flex-wrap gap-2 px-4 pb-3.5">
			{row.mark === "guess" ? (
				<>
					<Action
						disabled={state.busy}
						label={C.actions.confirm}
						onPress={() => actions.confirm(row.id)}
						testID="remember-confirm"
						tone="accent"
					/>
					<Action
						disabled={state.busy}
						label={C.actions.decline}
						onPress={() => actions.decline(row.id)}
						testID="remember-decline"
					/>
				</>
			) : null}
			{row.correctable ? (
				<Action
					disabled={state.busy}
					label={C.actions.correct}
					onPress={() => actions.startCorrect(row.id, row.text)}
					testID="remember-correct"
				/>
			) : null}
			<Action
				disabled={state.busy}
				label={C.actions.forget}
				onPress={() => actions.forget(row.id)}
				testID="remember-forget"
				tone="danger"
			/>
		</View>
	);
}
