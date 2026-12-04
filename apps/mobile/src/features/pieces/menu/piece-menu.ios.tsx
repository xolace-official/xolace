import { Button, Image, Menu } from "@expo/ui/swift-ui";
import { accessibilityLabel, frame } from "@expo/ui/swift-ui/modifiers";
import { ThemedHost } from "@/components/shared/themed-host";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import type { Piece } from "../pieces-data";
import { type MenuTone, PIECE_MENU } from "./menu-items";
import { RenameDialog } from "./rename-dialog";
import { usePieceMenuPick } from "./use-piece-menu-pick";

const GLYPH = 17;

/** A ready piece's ⋯ menu (#1007): Rename, Make again, Delete. */
export function PieceMenu({
	piece,
	tone,
	size,
}: {
	piece: Piece;
	tone: MenuTone;
	/** The square the ⋯ takes, all of it tappable. */
	size: number;
}) {
	const ink = useTokenColor(tone === "player" ? "player-ink" : "muted");
	const { pick, renaming, closeRename } = usePieceMenuPick(piece);
	return (
		<>
			<ThemedHost
				colorScheme={tone === "player" ? "dark" : undefined}
				matchContents
			>
				<Menu
					label={
						<Image
							color={ink}
							modifiers={[
								frame({ height: size, width: size }),
								accessibilityLabel(C.menu.label),
							]}
							size={GLYPH}
							systemName="ellipsis"
						/>
					}
				>
					{PIECE_MENU.map((item) => (
						<Button
							key={item.key}
							label={item.label}
							onPress={() => pick(item.key)}
							role={item.destructive ? "destructive" : undefined}
							systemImage={item.symbol}
						/>
					))}
				</Menu>
			</ThemedHost>
			{renaming ? (
				<RenameDialog onClose={closeRename} open piece={piece} />
			) : null}
		</>
	);
}
