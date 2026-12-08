import {
	Box,
	DropdownMenu,
	DropdownMenuItem,
	Text,
} from "@expo/ui/jetpack-compose";
import { size as square } from "@expo/ui/jetpack-compose/modifiers";
import { useState } from "react";
import { View } from "react-native";
import { Presets } from "react-native-pulsar";
import { ThemedHost } from "@/components/shared/themed-host";
import { PIECES_COPY as C } from "../copy";
import type { DraftTarget } from "../words-model";
import { Chip, DRAFT_CHIP } from "./chip";

/**
 * The Draft for me chip with a choice (Lyrics on, a description written):
 * the chip the others are, opening a Material menu of drafting lyrics or
 * polishing the description.
 */
export function DraftMenu({
	label,
	disabled,
	choices,
	onPick,
}: {
	label: string;
	disabled: boolean;
	choices: readonly DraftTarget[];
	onPick: (what: DraftTarget) => void;
}) {
	const [open, setOpen] = useState(false);
	return (
		<View>
			<Chip
				accessibilityHint={C.draft.menuHint}
				disabled={disabled}
				icon={DRAFT_CHIP.icon}
				label={label}
				onPress={() => setOpen(true)}
				testID={DRAFT_CHIP.testID}
			/>
			{/* The menu opens from the chip's corner, under a trigger nobody sees. */}
			<View className="absolute bottom-0 left-0">
				<ThemedHost matchContents>
					<DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)}>
						<DropdownMenu.Trigger>
							<Box modifiers={[square(1, 1)]} />
						</DropdownMenu.Trigger>
						<DropdownMenu.Items>
							{choices.map((what) => (
								<DropdownMenuItem
									key={what}
									onClick={() => {
										Presets.System.selection();
										setOpen(false);
										onPick(what);
									}}
								>
									<DropdownMenuItem.Text>
										<Text>{C.draft.choices[what]}</Text>
									</DropdownMenuItem.Text>
								</DropdownMenuItem>
							))}
						</DropdownMenu.Items>
					</DropdownMenu>
				</ThemedHost>
			</View>
		</View>
	);
}
