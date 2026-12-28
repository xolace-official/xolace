import CloseIcon from "@expo/material-symbols/close.xml";
import HelpIcon from "@expo/material-symbols/support.xml";
import { Stack } from "expo-router";
import { useHeaderOptions } from "@/lib/header-options";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import { ASKING } from "./copy";

const IOS = process.env.EXPO_OS === "ios";

/** The bar over each screen of the sheet. Back is the stack's own, where there is a way back. */
export function SheetHeader({
	onDone,
	onHelp,
	size = "small",
	title = "",
}: {
	onDone: () => void;
	onHelp: () => void;
	size?: "large" | "small";
	title?: string;
}) {
	const options = useHeaderOptions(size);
	const danger = useTokenColor("danger-ink");
	return (
		<>
			<Stack.Screen options={{ ...options, headerShown: true, title }} />
			<Stack.Toolbar placement="right">
				<Stack.Toolbar.Button
					accessibilityLabel={COPY.help}
					icon={IOS ? "lifepreserver" : HelpIcon}
					onPress={onHelp}
					separateBackground
					tintColor={danger}
				/>
				{IOS ? (
					<Stack.Toolbar.Button onPress={onDone}>
						{ASKING.done}
					</Stack.Toolbar.Button>
				) : (
					// Android's bar takes icons only.
					<Stack.Toolbar.Button
						accessibilityLabel={ASKING.done}
						icon={CloseIcon}
						onPress={onDone}
					/>
				)}
			</Stack.Toolbar>
		</>
	);
}
