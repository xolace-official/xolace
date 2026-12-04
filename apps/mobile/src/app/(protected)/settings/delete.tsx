import { useLocalSearchParams } from "expo-router";
import { wipePieceWords } from "@/features/pieces/words-store";
import { wipeReflectDraft } from "@/features/reflect/reflect-draft";
import { DeleteSheetScreen } from "@/features/settings/privacy/delete/delete-sheet";
import { DeleteSheetData } from "@/features/settings/privacy/delete/delete-sheet-data";
import { sheetKind } from "@/features/settings/privacy/privacy-model";

/**
 * What this device kept goes with a wipe: Reflect's draft, a piece's words
 * (#1008). Account deletion drops the words too.
 */
function wipeDeviceDrafts() {
	wipePieceWords();
	return wipeReflectDraft();
}

export default function DeleteRoute() {
	const { kind } = useLocalSearchParams<{ kind?: string }>();
	return (
		<DeleteSheetData
			kind={sheetKind(kind)}
			onAccountDeleted={wipePieceWords}
			onDataWiped={wipeDeviceDrafts}
		>
			<DeleteSheetScreen />
		</DeleteSheetData>
	);
}
