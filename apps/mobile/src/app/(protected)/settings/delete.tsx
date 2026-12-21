import { useLocalSearchParams } from "expo-router";
import { wipePieceWords } from "@/features/pieces/words-store";
import { wipeReflectDraft } from "@/features/reflect/reflect-draft";
import { DeleteSheetScreen } from "@/features/settings/privacy/delete/delete-sheet";
import { DeleteSheetData } from "@/features/settings/privacy/delete/delete-sheet-data";
import { sheetKind } from "@/features/settings/privacy/privacy-model";
import { clearAccountDeviceData } from "@/lib/storage/account-device-data";

/**
 * What this device kept goes with a wipe: Reflect's draft, a piece's words
 * (#1008), the contacts picked for kits (#1235). Account deletion drops the
 * words and the contacts too.
 */
async function wipeDeviceDrafts() {
	wipePieceWords();
	await Promise.all([wipeReflectDraft(), clearAccountDeviceData()]);
}

function wipeOnAccountDeleted() {
	wipePieceWords();
	clearAccountDeviceData().catch(() => undefined);
}

export default function DeleteRoute() {
	const { kind } = useLocalSearchParams<{ kind?: string }>();
	return (
		<DeleteSheetData
			kind={sheetKind(kind)}
			onAccountDeleted={wipeOnAccountDeleted}
			onDataWiped={wipeDeviceDrafts}
		>
			<DeleteSheetScreen />
		</DeleteSheetData>
	);
}
