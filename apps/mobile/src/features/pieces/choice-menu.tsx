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
import { PressScale } from "@/components/shared/press-scale";
import { ThemedHost } from "@/components/shared/themed-host";
import { type ChoiceMenuProps, TriggerFace } from "./choice-face";

/**
 * A trigger that opens a menu of choices: on Android the trigger as drawn,
 * opening a Material menu anchored under it.
 */
export function ChoiceMenu<T extends string>({
	choices,
	onPick,
	disabled,
	label,
	menuHint,
	offHint,
	testID,
	haptic,
	children,
}: ChoiceMenuProps<T>) {
	const [open, setOpen] = useState(false);
	return (
		<View>
			<PressScale
				accessibilityHint={offHint ?? menuHint}
				accessibilityLabel={label}
				accessibilityState={{ disabled }}
				disabled={disabled}
				haptic={haptic}
				onPress={() => setOpen(true)}
				testID={testID}
			>
				<TriggerFace>{children}</TriggerFace>
			</PressScale>
			{/* The menu opens from the trigger's corner, under an anchor nobody sees. */}
			<View className="absolute bottom-0 left-0">
				<ThemedHost matchContents>
					<DropdownMenu expanded={open} onDismissRequest={() => setOpen(false)}>
						<DropdownMenu.Trigger>
							<Box modifiers={[square(1, 1)]} />
						</DropdownMenu.Trigger>
						<DropdownMenu.Items>
							{choices.map((c) => (
								<DropdownMenuItem
									key={c.id}
									onClick={() => {
										Presets.System.selection();
										setOpen(false);
										onPick(c.id);
									}}
								>
									<DropdownMenuItem.Text>
										<Text>{c.label}</Text>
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
