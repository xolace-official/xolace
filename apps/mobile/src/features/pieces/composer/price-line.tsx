import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { PIECES_COPY as C } from "../copy";
import { usePiecesScreen } from "../pieces-data";
import { isBusy, priceLine } from "../pieces-model";

/** Under the words: one piece at a time, why the last tap didn't start, or the price. */
export function PriceLine({ lengthS }: { lengthS: number }) {
	const { state, actions } = usePiecesScreen();
	if (isBusy(state.pieces)) {
		return (
			<AppText color="subtle" variant="caption">
				{C.busy}
			</AppText>
		);
	}
	if (state.notice) {
		return (
			<AppText color="dangerInk" variant="caption" weight="semibold">
				{state.notice}
			</AppText>
		);
	}
	const line = priceLine(lengthS, state.total, state.quoted);
	if (line.kind === "loading") {
		return null;
	}
	if (line.kind === "short") {
		return (
			<PressScale accessibilityRole="link" onPress={actions.openCredits}>
				<AppText color="dangerInk" variant="caption" weight="semibold">
					{line.text}
				</AppText>
			</PressScale>
		);
	}
	return (
		<AppText color="subtle" variant="caption">
			{line.text}
		</AppText>
	);
}
