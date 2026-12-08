import {
	Box,
	Column,
	DropdownMenu,
	DropdownMenuItem,
	Text,
} from "@expo/ui/jetpack-compose";
import { size as square } from "@expo/ui/jetpack-compose/modifiers";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Icon } from "@/components/shared/icon";
import { ThemedHost } from "@/components/shared/themed-host";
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
	const danger = useTokenColor("danger");
	const muted = useTokenColor("muted");
	const items = pieceMenu(usePiecesScreen().state.reach);
	const { pick, renaming, closeRename } = usePieceMenuPick(piece);
	const [open, setOpen] = useState(false);
	return (
		<View>
			<Pressable
				accessibilityLabel={C.menu.label}
				accessibilityRole="button"
				className="items-center justify-center"
				onPress={() => setOpen(true)}
				style={{ height: size, width: size }}
				testID="piece-menu"
			>
				<Icon
					color={ink}
					name={{ android: "more_horiz", ios: "ellipsis" }}
					size={GLYPH}
				/>
			</Pressable>
			{/* The menu opens from the ⋯'s corner, under a trigger nobody sees. */}
			<View className="absolute right-0 bottom-0">
				<ThemedHost
					colorScheme={tone === "player" ? "dark" : undefined}
					matchContents
				>
					<DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)}>
						<DropdownMenu.Trigger>
							<Box modifiers={[square(1, 1)]} />
						</DropdownMenu.Trigger>
						<DropdownMenu.Items>
							{items.map((item) => (
								<DropdownMenuItem
									enabled={item.off === null}
									key={item.key}
									onClick={() => {
										setOpen(false);
										pick(item.key);
									}}
								>
									<DropdownMenuItem.Text>
										<Column>
											<Text
												color={
													item.destructive && !item.off ? danger : undefined
												}
											>
												{item.label}
											</Text>
											{item.off ? <Text color={muted}>{item.off}</Text> : null}
										</Column>
									</DropdownMenuItem.Text>
								</DropdownMenuItem>
							))}
						</DropdownMenu.Items>
					</DropdownMenu>
				</ThemedHost>
			</View>
			{renaming ? (
				<RenameDialog onClose={closeRename} open piece={piece} />
			) : null}
		</View>
	);
}
