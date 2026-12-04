import { Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { type RefusedPiece, usePiecesScreen } from "../pieces-data";
import { refusedCard } from "../words-model";

const XMARK: IconName = { android: "close", ios: "xmark" };
const GLYPH = 14;
/** The smallest tap target, in points (Apple's HIG). */
const MIN_TARGET = 44;
const HIT = (MIN_TARGET - GLYPH) / 2;

/**
 * Words ElevenLabs turned away (#999): the maker's words, why, its
 * suggestion with Use this and Edit mine, and ✕. Nothing was held. Stays
 * until one of those, or 7 days.
 */
export function RefusedCard({ piece }: { piece: RefusedPiece }) {
	const { actions } = usePiecesScreen();
	const subtle = useTokenColor("muted");
	const { choices, line, suggestion } = refusedCard(piece);
	return (
		<View className="gap-2.5 py-3" testID="piece-refused">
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
					testID="piece-refused-dismiss"
				>
					<Icon color={subtle} name={XMARK} size={GLYPH} />
				</Pressable>
			</View>
			<View className="gap-1.5 rounded-tile bg-surface px-4 py-3">
				<AppText variant="callout">{line}</AppText>
				{suggestion ? (
					<AppText
						testID="piece-refused-suggestion"
						variant="body"
						weight="semibold"
					>
						{suggestion}
					</AppText>
				) : null}
			</View>
			<View className="flex-row gap-2">
				{choices.map((choice) => (
					<PressScale
						accessibilityRole="button"
						className="self-start rounded-full bg-surface px-4 py-2"
						key={choice.id}
						onPress={() => actions.reuse(piece._id, choice.words)}
						testID={`piece-refused-${choice.id}`}
					>
						<AppText variant="callout" weight="semibold">
							{choice.label}
						</AppText>
					</PressScale>
				))}
			</View>
		</View>
	);
}
