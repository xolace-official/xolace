import type { Id } from "@xolace/backend/dataModel";
import { useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { ComposerScreen } from "@/features/pieces/composer-screen";
import {
	useNoticeOpened,
	useSeeingPieces,
} from "@/features/pieces/notice/use-notice";
import { PiecesData } from "@/features/pieces/pieces-data";
import { TwigWords } from "@/features/pieces/words-store";

/**
 * The composer; `?piece=<id>` (credit activity's link) opens it at that
 * piece, and `?twig=<stepId>` (Kindling's Make one for this, #1010) makes a
 * piece for that twig, from words of its own. A piece's push or banner
 * adds `from` and `notice`, so the open is counted (#1011).
 */
export default function ComposePieceRoute() {
	const { from, notice, piece, twig } = useLocalSearchParams<{
		from?: string;
		notice?: string;
		piece?: string;
		twig?: string;
	}>();
	useSeeingPieces(useIsFocused());
	useNoticeOpened(from, notice, piece);
	return (
		<TwigWords twig={twig as Id<"path_steps"> | undefined}>
			<PiecesData place="thread">
				<ComposerScreen focus={piece} />
			</PiecesData>
		</TwigWords>
	);
}
