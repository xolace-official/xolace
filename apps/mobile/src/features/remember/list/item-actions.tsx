import { MEMORY_CORRECTION_MAX_CHARS } from "@xolace/backend/shared";
import { TextInput, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { REMEMBER_COPY as C } from "@/features/remember/copy";
import { Action } from "@/features/remember/list/action";
import { useRememberScreen } from "@/features/remember/remember-data";
import { declineLabelOf, type Row } from "@/features/remember/remember-model";
import { useTokenColor } from "@/lib/use-token-color";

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
						label={declineLabelOf(row)}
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
