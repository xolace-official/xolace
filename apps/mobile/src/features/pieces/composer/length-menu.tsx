import {
	DropdownMenu,
	DropdownMenuItem,
	FilledTonalButton,
	Text,
} from "@expo/ui/jetpack-compose";
import { useState } from "react";
import { Presets } from "react-native-pulsar";
import { ThemedHost } from "@/components/shared/themed-host";
import { PIECES_COPY as C } from "../copy";
import { lengthLabel, PIECE_LENGTHS_S, piecePrice } from "../pieces-model";

/** The length, 30 s to 3 min, each with its price: a Material dropdown. */
export function LengthMenu({
	value,
	onChange,
}: {
	value: number;
	onChange: (lengthS: number) => void;
}) {
	const [open, setOpen] = useState(false);
	return (
		<ThemedHost matchContents>
			<DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)}>
				<DropdownMenu.Trigger>
					<FilledTonalButton onClick={() => setOpen(true)}>
						<Text>{`${lengthLabel(value)} ▾`}</Text>
					</FilledTonalButton>
				</DropdownMenu.Trigger>
				<DropdownMenu.Items>
					{PIECE_LENGTHS_S.map((s) => {
						const label = C.lengthOption(lengthLabel(s), piecePrice(s));
						return (
							<DropdownMenuItem
								key={s}
								onClick={() => {
									Presets.System.selection();
									setOpen(false);
									onChange(s);
								}}
							>
								<DropdownMenuItem.Text>
									<Text>{s === value ? `✓ ${label}` : label}</Text>
								</DropdownMenuItem.Text>
							</DropdownMenuItem>
						);
					})}
				</DropdownMenu.Items>
			</DropdownMenu>
		</ThemedHost>
	);
}
