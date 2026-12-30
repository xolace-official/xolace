import { KIT_LIMITS } from "@xolace/backend/shared";
import { Stack } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { useHeaderOptions } from "@/lib/header-options";
import { KeyboardForm } from "@/lib/keyboard/keyboard-form";
import { useKeepsWords, useWordsBack } from "@/lib/use-kept-words";
import { MAKE_KIT } from "../copy";
import { useKitInHand, useMakeKitScreen } from "../make-data";
import { type ItemWords, isSameWords, wordsReady } from "../make-model";
import { KindIcon } from "./kind-icon";
import { WordsField } from "./words-field";

const COPY = MAKE_KIT.item;
const MAX = KIT_LIMITS.itemFieldMaxChars;
const BLANK: ItemWords = { howToTell: "", name: "", note: "", whenToUse: "" };

/**
 * The page sheet for a step of their own, or changing an item's words. Add and
 * Save stay off until what to do and when to use it have words. What a Xolace
 * item is keeps its name: only when to use it, how to tell and their note are
 * theirs to say. A piece is theirs, so they name it.
 */
export function ItemSheet({ itemKey }: { itemKey?: string }) {
	const { actions, kitKey } = useMakeKitScreen();
	const item = useKitInHand()?.kit.items.find((i) => i.key === itemKey);
	const [start] = useState<ItemWords>(() =>
		item
			? {
					howToTell: item.howToTell,
					name: item.name,
					note: item.note ?? "",
					whenToUse: item.whenToUse,
				}
			: BLANK
	);
	// With what it said, so words over something memory has since forgotten never come back.
	const sheet = `kits/make/item|${kitKey}|${itemKey ?? ""}|${JSON.stringify(start)}`;
	const back = useWordsBack<ItemWords>(sheet);
	const [words, setWords] = useState(back ?? start);
	useKeepsWords(sheet, () => (isSameWords(words, start) ? undefined : words));
	const own = !item || item.kind === "plain" || item.kind === "piece";
	const ready = wordsReady(words);
	return (
		<View className="flex-1 bg-background">
			<Stack.Screen
				options={{
					...useHeaderOptions("small"),
					title: item ? COPY.editTitle : COPY.own,
				}}
			/>
			<Stack.Toolbar placement="left">
				<Stack.Toolbar.Button onPress={actions.leaveSheet}>
					{COPY.cancel}
				</Stack.Toolbar.Button>
			</Stack.Toolbar>
			<Stack.Toolbar placement="right">
				<Stack.Toolbar.Button
					disabled={!ready}
					onPress={() => actions.writeItem(words, item?.key)}
				>
					{item ? COPY.save : COPY.add}
				</Stack.Toolbar.Button>
			</Stack.Toolbar>
			<KeyboardForm
				contentClassName="gap-5 px-gutter pt-4 pb-safe-offset-8"
				testID="make-kit-item"
			>
				{own ? (
					<WordsField
						autoFocus={!item}
						example={COPY.name.example}
						hint={COPY.name.hint}
						label={COPY.name.label}
						max={MAX}
						onChange={(name) => setWords({ ...words, name })}
						returnKey="next"
						testID="make-kit-item-name"
						value={words.name}
					/>
				) : (
					<View className="flex-row items-center gap-3">
						<KindIcon item={item} />
						<AppText className="flex-1" variant="headline">
							{item.name}
						</AppText>
					</View>
				)}
				<WordsField
					example={COPY.whenToUse.example}
					hint={COPY.whenToUse.hint}
					label={COPY.whenToUse.label}
					max={MAX}
					onChange={(whenToUse) => setWords({ ...words, whenToUse })}
					returnKey="next"
					testID="make-kit-item-when"
					value={words.whenToUse}
				/>
				<WordsField
					example={COPY.howToTell.example}
					hint={COPY.howToTell.hint}
					label={COPY.howToTell.label}
					max={MAX}
					onChange={(howToTell) => setWords({ ...words, howToTell })}
					optional
					returnKey="next"
					value={words.howToTell}
				/>
				<WordsField
					example={COPY.note.example}
					hint={COPY.note.hint}
					label={COPY.note.label}
					max={KIT_LIMITS.noteMaxChars}
					onChange={(note) => setWords({ ...words, note })}
					optional
					returnKey="newline"
					testID="make-kit-item-note"
					value={words.note ?? ""}
				/>
				{ready ? null : (
					<AppText className="px-1" color="subtle" variant="footnote">
						{own ? COPY.needsBoth : COPY.needsWhen}
					</AppText>
				)}
			</KeyboardForm>
		</View>
	);
}
