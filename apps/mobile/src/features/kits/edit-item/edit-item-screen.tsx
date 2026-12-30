import { KIT_LIMITS } from "@xolace/backend/shared";
import { Stack } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Loading } from "@/components/shared/loading";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { useHeaderOptions } from "@/lib/header-options";
import { KeyboardForm } from "@/lib/keyboard/keyboard-form";
import { useKeepsWords, useWordsBack } from "@/lib/use-kept-words";
import { MAKE_KIT } from "../make/copy";
import { WordsField } from "../make/item/words-field";
import { EDIT_ITEM } from "./copy";
import { useEditItemScreen } from "./edit-item-data";
import {
	canRename,
	type EditedWords,
	editReady,
	isEdited,
	stepsProblem,
	wordsOf,
} from "./edit-item-model";

const FIELD = MAKE_KIT.item;
const MAX = KIT_LIMITS.itemFieldMaxChars;
/** Room to type a step too many: the line under it says so. */
const STEPS_MAX = (KIT_LIMITS.stepsMax + 1) * (KIT_LIMITS.stepMaxChars + 1);

function Fields({
	item,
	kitId,
	saving,
}: {
	item: KitPageItem;
	kitId: string;
	saving: boolean;
}) {
	const { actions } = useEditItemScreen();
	// With what it says now, so words over something memory has since forgotten never come back.
	const sheet = `kits/edit-item|${kitId}|${item.itemKey}|${JSON.stringify(wordsOf(item))}`;
	const back = useWordsBack<EditedWords>(sheet);
	const [words, setWords] = useState(() => back ?? wordsOf(item));
	useKeepsWords(sheet, () => (isEdited(words, item) ? words : undefined), {
		stays: saving,
	});
	return (
		<>
			<Stack.Toolbar placement="right">
				<Stack.Toolbar.Button
					disabled={saving || !editReady(words)}
					onPress={() => actions.save(words)}
				>
					{saving ? EDIT_ITEM.saving : EDIT_ITEM.save}
				</Stack.Toolbar.Button>
			</Stack.Toolbar>
			<KeyboardForm
				contentClassName="gap-5 px-gutter pt-4 pb-safe-offset-8"
				testID="kit-edit-item"
			>
				<AppText color="muted" variant="callout">
					{EDIT_ITEM.line}
				</AppText>
				{canRename(item) ? (
					<WordsField
						example={FIELD.name.example}
						label={FIELD.name.label}
						max={MAX}
						onChange={(name) => setWords({ ...words, name })}
						returnKey="next"
						testID="kit-edit-item-name"
						value={words.name}
					/>
				) : (
					<AppText variant="headline">{item.name}</AppText>
				)}
				<WordsField
					example={FIELD.whenToUse.example}
					label={FIELD.whenToUse.label}
					max={MAX}
					onChange={(whenToUse) => setWords({ ...words, whenToUse })}
					returnKey="next"
					testID="kit-edit-item-when"
					value={words.whenToUse}
				/>
				<WordsField
					example={EDIT_ITEM.steps.example}
					hint={stepsProblem(words.steps) ?? EDIT_ITEM.steps.hint}
					label={EDIT_ITEM.steps.label}
					max={STEPS_MAX}
					onChange={(steps) => setWords({ ...words, steps })}
					optional
					returnKey="newline"
					testID="kit-edit-item-steps"
					value={words.steps}
				/>
				<WordsField
					example={FIELD.howToTell.example}
					label={FIELD.howToTell.label}
					max={MAX}
					onChange={(howToTell) => setWords({ ...words, howToTell })}
					optional
					testID="kit-edit-item-how"
					value={words.howToTell}
				/>
			</KeyboardForm>
		</>
	);
}

/** One item of their copy, in their own words (#1243). */
export function EditItemScreen() {
	const { actions, state } = useEditItemScreen();
	return (
		<View className="flex-1 bg-background">
			<Stack.Screen
				options={{ ...useHeaderOptions("small"), title: EDIT_ITEM.title }}
			/>
			<Stack.Toolbar placement="left">
				<Stack.Toolbar.Button onPress={actions.cancel}>
					{EDIT_ITEM.cancel}
				</Stack.Toolbar.Button>
			</Stack.Toolbar>
			{state.phase === "ready" ? (
				<Fields item={state.item} kitId={state.kitId} saving={state.saving} />
			) : (
				<View className="flex-1 items-center justify-center px-10">
					{state.phase === "loading" ? (
						<Loading>
							<ActivityIndicator accessibilityLabel={EDIT_ITEM.loading} />
						</Loading>
					) : (
						<AppText center variant="headline">
							{EDIT_ITEM.closed}
						</AppText>
					)}
				</View>
			)}
		</View>
	);
}
