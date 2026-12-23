import { ItemButton } from "../items/item-button";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { KIT_SUBMIT } from "../submit/copy";

/**
 * Sends a kit of theirs to the team, when they may: by the shelf's own screen, or
 * right away for a delisted one that only its link can come back to (#1247).
 */
export function SendForReview({
	label,
	testID,
}: {
	label: string;
	testID: string;
}) {
	const { actions, fix } = useKitPageScreen();
	const { canSendFix, canSubmit } = useReadyKit();
	if (canSendFix) {
		return (
			<ItemButton
				disabled={fix.busy}
				label={fix.busy ? KIT_SUBMIT.sending : label}
				onPress={fix.send}
				quiet
				testID={testID}
			/>
		);
	}
	return canSubmit ? (
		<ItemButton
			label={label}
			onPress={actions.putOnShelf}
			quiet
			testID={testID}
		/>
	) : null;
}
