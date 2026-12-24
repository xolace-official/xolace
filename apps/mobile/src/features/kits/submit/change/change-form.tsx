import { KIT_LIMITS } from "@xolace/backend/shared";
import { useState } from "react";
import { ItemButton } from "../../items/item-button";
import { MAKE_KIT } from "../../make/copy";
import { WordsField } from "../../make/item/words-field";
import { KIT_SUBMIT } from "../copy";
import {
	nameIsFixed,
	type PartWords,
	partReady,
	type ToChange,
	wordsOf,
} from "../shelf-words";
import { useKitForShelf, useSubmitScreen } from "../submit-data";

const COPY = KIT_SUBMIT.change;
const ITEM = MAKE_KIT.item;
const MAX = KIT_LIMITS.itemFieldMaxChars;

/** An item's fields: every word of it anyone will read, its steps too. */
function ItemFields({
	fixedName,
	onChange,
	words,
}: {
	/** The item keeps the name Xolace gave it (`nameIsFixed`). */
	fixedName: boolean;
	onChange: (words: PartWords) => void;
	words: PartWords;
}) {
	return (
		<>
			{fixedName ? null : (
				<WordsField
					example={ITEM.name.example}
					label={ITEM.name.label}
					max={MAX}
					onChange={(name) => onChange({ ...words, name })}
					returnKey="next"
					testID="kit-submit-words-name"
					value={words.name}
				/>
			)}
			{words.slot === undefined ? null : (
				<WordsField
					example=""
					label={COPY.slot}
					max={MAX}
					onChange={(slot) => onChange({ ...words, slot })}
					returnKey="next"
					testID="kit-submit-words-slot"
					value={words.slot}
				/>
			)}
			<WordsField
				example={ITEM.whenToUse.example}
				label={ITEM.whenToUse.label}
				max={MAX}
				onChange={(whenToUse) => onChange({ ...words, whenToUse })}
				returnKey="next"
				testID="kit-submit-words-when"
				value={words.whenToUse}
			/>
			{words.steps.map((step, i) => (
				<WordsField
					example=""
					// biome-ignore lint/suspicious/noArrayIndexKey: the form keeps every step in its place.
					key={i}
					label={COPY.step(i + 1)}
					max={KIT_LIMITS.stepMaxChars}
					onChange={(next) =>
						onChange({
							...words,
							steps: words.steps.map((s, at) => (at === i ? next : s)),
						})
					}
					optional
					returnKey="next"
					value={step}
				/>
			))}
			<WordsField
				example={ITEM.howToTell.example}
				label={ITEM.howToTell.label}
				max={MAX}
				onChange={(howToTell) => onChange({ ...words, howToTell })}
				optional
				returnKey="next"
				value={words.howToTell}
			/>
			<WordsField
				example={ITEM.note.example}
				label={ITEM.note.label}
				max={KIT_LIMITS.noteMaxChars}
				onChange={(note) => onChange({ ...words, note })}
				optional
				returnKey="newline"
				value={words.note ?? ""}
			/>
		</>
	);
}

/** Writing over one part, in place. */
export function ChangeForm({
	onClose,
	part: { item, key },
}: {
	onClose: () => void;
	part: ToChange;
}) {
	const { actions } = useSubmitScreen();
	const { shelf } = useKitForShelf();
	const [words, setWords] = useState(() => wordsOf(shelf, key));
	return (
		<>
			{item ? (
				<ItemFields
					fixedName={nameIsFixed(item)}
					onChange={setWords}
					words={words}
				/>
			) : (
				<WordsField
					example=""
					label={key === "name" ? COPY.name : COPY.forWhen}
					max={
						key === "name"
							? KIT_LIMITS.nameMaxChars
							: KIT_LIMITS.forWhenMaxChars
					}
					onChange={(name) => setWords({ ...words, name })}
					testID="kit-submit-words-line"
					value={words.name}
				/>
			)}
			<ItemButton
				disabled={!partReady(key, words)}
				label={COPY.save}
				onPress={() => {
					actions.rewrite(key, words);
					onClose();
				}}
				testID="kit-submit-words-save"
			/>
			<ItemButton label={COPY.cancel} onPress={onClose} quiet />
		</>
	);
}
