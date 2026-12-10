import { Pressable, View } from "react-native";
import { AppMenu } from "@/components/shared/app-menu";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { type Piece, usePiecesScreen } from "../pieces-data";
import { type MenuTone, pieceMenu } from "./menu-items";
import { RenameDialog } from "./rename-dialog";
import { usePieceMenuPick } from "./use-piece-menu-pick";

const GLYPH = 20;

/**
 * A ready piece's ⋯ menu (#1007): Rename, Make again, Delete. Without a
 * connection, Rename and Delete are off and say why under their label (#1009).
 * In the player, whose glass is always dark, the menu is drawn dark too.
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
	const items = pieceMenu(usePiecesScreen().state.reach);
	const { pick, renaming, closeRename } = usePieceMenuPick(piece);
	return (
		<View>
			<AppMenu
				dark={tone === "player"}
				items={items.map((item) => ({
					danger: item.destructive,
					description: item.off,
					disabled: item.off !== null,
					key: item.key,
					label: item.label,
				}))}
				onPick={pick}
			>
				<Pressable
					accessibilityLabel={C.menu.label}
					accessibilityRole="button"
					className="items-center justify-center"
					style={{ height: size, width: size }}
					testID="piece-menu"
				>
					<Icon
						color={ink}
						name={{ android: "more_horiz", ios: "ellipsis" }}
						size={GLYPH}
					/>
				</Pressable>
			</AppMenu>
			{renaming ? (
				<RenameDialog onClose={closeRename} open piece={piece} />
			) : null}
		</View>
	);
}
