import { Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { type FailedPiece, usePiecesScreen } from "../pieces-data";

const XMARK: IconName = { android: "close", ios: "xmark" };
const GLYPH = 14;
/** The smallest tap target, in points (Apple's HIG). */
const MIN_TARGET = 44;
const HIT = (MIN_TARGET - GLYPH) / 2;

/**
 * A piece that didn't come through (#998): the maker's words, that the
 * credits are back, "Use these words" and ✕. Stays until either, or 7 days.
 */
export function FailedCard({ piece }: { piece: FailedPiece }) {
	const { actions } = usePiecesScreen();
	const subtle = useTokenColor("muted");
	return (
		<View className="gap-2.5 py-3" testID="piece-failed">
			<View className="flex-row items-start gap-3">
				<AppText
					className="flex-1"
					color="muted"
					numberOfLines={3}
					variant="footnote"
				>
					{piece.description}
				</AppText>
				<Pressable
					accessibilityLabel={C.dismiss}
					accessibilityRole="button"
					hitSlop={HIT}
					onPress={() => actions.dismiss(piece._id)}
					testID="piece-failed-dismiss"
				>
					<Icon color={subtle} name={XMARK} size={GLYPH} />
				</Pressable>
			</View>
			<View className="gap-0.5 rounded-tile bg-surface px-4 py-3">
				<AppText variant="body" weight="semibold">
					{C.failed}
				</AppText>
				<AppText color="subtle" variant="caption">
					{C.released(piece.released)}
				</AppText>
			</View>
			<PressScale
				accessibilityRole="button"
				className="self-start rounded-full bg-surface px-4 py-2"
				onPress={() => actions.reuse(piece._id, piece)}
				testID="piece-failed-reuse"
			>
				<AppText variant="callout" weight="semibold">
					{C.useWords}
				</AppText>
			</PressScale>
		</View>
	);
}
