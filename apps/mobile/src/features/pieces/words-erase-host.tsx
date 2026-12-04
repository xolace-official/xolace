import { useDropErasedWords } from "./use-drop-erased-words";

/** A root host (#1008): the composer's words never outlive a wipe or deletion. */
export function WordsEraseHost() {
	useDropErasedWords();
	return null;
}
