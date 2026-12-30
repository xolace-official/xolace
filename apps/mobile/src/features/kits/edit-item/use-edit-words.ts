import { useState } from "react";
import type { KitPageItem } from "@/components/support-kit/support-kit-model";
import { useKeepsWords, useWordsBack } from "@/lib/use-kept-words";
import { type EditedWords, isSameWords, wordsOf } from "./edit-item-model";

/** The words being typed over an item, from what it said as the form opened. */
export function useEditWords({
	item,
	kitId,
	saving,
}: {
	item: KitPageItem;
	kitId: string;
	saving: boolean;
}) {
	const [start] = useState(() => wordsOf(item));
	// With what it said, so words over something memory has since forgotten never come back.
	const sheet = `kits/edit-item|${kitId}|${item.itemKey}|${JSON.stringify(start)}`;
	const back = useWordsBack<EditedWords>(sheet);
	const [words, setWords] = useState(back ?? start);
	const edited = !isSameWords(words, start);
	useKeepsWords(sheet, () => (edited ? words : undefined), {
		// Changed elsewhere since, it opens on other words next time, so these couldn't come back.
		stays: saving || (edited && !isSameWords(start, wordsOf(item))),
	});
	return { setWords, words };
}
