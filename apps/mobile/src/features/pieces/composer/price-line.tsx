import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { PIECES_COPY as C } from "../copy";
import { usePiecesScreen } from "../pieces-data";
import { isBusy, priceLine } from "../pieces-model";

/**
 * Under the words: offline or Xolace out of reach (#1009), Make paused
 * (#1003), one piece at a time, why the last tap didn't start, the price,
 * or what's short and the ways past it.
 */
export function PriceLine({ lengthS }: { lengthS: number }) {
	const { state, actions } = usePiecesScreen();
	const line = priceLine(
		lengthS,
		state.total,
		state.quoted,
		state.paused,
		state.reach
	);
	if (line.kind === "unreachable") {
		return (
			<AppText color="subtle" testID="piece-offline" variant="caption">
				{line.text}
			</AppText>
		);
	}
	if (line.kind === "paused") {
		return (
			<AppText color="subtle" testID="piece-paused" variant="caption">
				{line.text}
			</AppText>
		);
	}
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
	if (line.kind === "loading") {
		return null;
	}
	if (line.kind === "short") {
		// Short (#1002): the price, what's missing, a length they can afford
		// to pick (never switched for them), and talk's packs sheet with Plus.
		const { shorter } = line;
		return (
			<View className="gap-0.5">
				<AppText color="subtle" variant="caption">
					{line.price}
				</AppText>
				<AppText color="dangerInk" variant="caption" weight="semibold">
					{line.missing}
				</AppText>
				{shorter ? (
					<PressScale
						accessibilityRole="button"
						onPress={() => actions.setWords({ lengthS: shorter.lengthS })}
					>
						<AppText color="subtle" variant="caption">
							{shorter.text}
						</AppText>
					</PressScale>
				) : null}
				<PressScale accessibilityRole="link" onPress={actions.openCredits}>
					<AppText color="accentInk" variant="caption" weight="semibold">
						{line.getCredits}
					</AppText>
				</PressScale>
			</View>
		);
	}
	return (
		<AppText color="subtle" variant="caption">
			{line.text}
		</AppText>
	);
}
