import { Button, Image, Menu, Text } from "@expo/ui/swift-ui";
import {
	accessibilityLabel,
	disabled,
	frame,
} from "@expo/ui/swift-ui/modifiers";
import { ThemedHost } from "@/components/shared/themed-host";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { type Piece, usePiecesScreen } from "../pieces-data";
import { type MenuTone, pieceMenu } from "./menu-items";
import { RenameDialog } from "./rename-dialog";
import { usePieceMenuPick } from "./use-piece-menu-pick";

const GLYPH = 17;

/**
 * A ready piece's ⋯ menu (#1007): Rename, Make again, Delete. Without a
 * connection, Rename and Delete are off and say why under their label (#1009).
 */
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
	const items = pieceMenu(usePiecesScreen().state.reach);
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
					{items.map((item) =>
						item.off ? (
							// Two texts in a menu button: its title and a subtitle.
							<Button
								key={item.key}
								modifiers={[disabled(true)]}
								onPress={() => undefined}
							>
								<Text>{item.label}</Text>
								<Text>{item.off}</Text>
							</Button>
						) : (
							<Button
								key={item.key}
								label={item.label}
								onPress={() => pick(item.key)}
								role={item.destructive ? "destructive" : undefined}
								systemImage={item.symbol}
							/>
						)
					)}
				</Menu>
			</ThemedHost>
			{renaming ? (
				<RenameDialog onClose={closeRename} open piece={piece} />
			) : null}
		</>
	);
}
