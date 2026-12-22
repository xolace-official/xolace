import type { Id } from "@xolace/backend/dataModel";
import { useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { HelpMenu } from "@/components/shared/help-menu";
import { ComposerScreen } from "@/features/pieces/composer-screen";
import {
	useNoticeOpened,
	useSeeingPieces,
} from "@/features/pieces/notice/use-notice";
import { PiecesData } from "@/features/pieces/pieces-data";
import { SlotWords } from "@/features/pieces/words-store";
import { useHelpMenu } from "@/lib/help-menu/use-help-menu";

/**
 * The composer; `?piece=<id>` (credit activity's link) opens it at that
 * piece, and `?twig=<stepId>` (Kindling's Make one for this, #1010) makes a
 * piece for that twig, from words of its own; `?kit=` ("Make a piece for this
 * kit", #1239) makes one for the kit being made, from its "for when…". A piece's push or banner
 * adds `from` and `notice`, so the open is counted (#1011). The ⋯ menu
 * offers Help (the FAQ's Pieces topic) and Report a problem (#1067).
 */
export default function ComposePieceRoute() {
	const { from, kit, notice, piece, twig } = useLocalSearchParams<{
		from?: string;
		kit?: string;
		notice?: string;
		piece?: string;
		twig?: string;
	}>();
	useSeeingPieces(useIsFocused());
	useNoticeOpened(from, notice, piece);
	const help = useHelpMenu("pieces");
	return (
		<SlotWords kit={kit} twig={twig as Id<"path_steps"> | undefined}>
			<HelpMenu {...help} />
			{/* A new twig or kit is a new visit: remount, so the left one is counted with its own words. */}
			<PiecesData key={twig ?? kit ?? "make"} place="thread">
				<ComposerScreen focus={piece} />
			</PiecesData>
		</SlotWords>
	);
}
