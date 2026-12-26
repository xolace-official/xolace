import { Stack } from "expo-router";
import { COPY } from "@/features/care/help/copy";
import { useSavedChatsOpen } from "@/features/chat/saved/use-saved-chats";
import { useKeptForHelp } from "@/features/launch/use-cant-reach-help";
import { useHeaderOptions } from "@/lib/header-options";

const MESSAGE_OPTIONS = { headerShown: false };
const HELP_OPTIONS = { headerBackTitle: "Back", title: COPY.title };

/**
 * Open only while the launch gate can't reach Xolace (`rootGate`). Crisis resources sit here too,
 * a second way in to the same bundled screen, so they open without passing the gate. So do the
 * chats this phone has, behind their person's app lock.
 */
export default function CantReachLayout() {
	const headerOptions = useHeaderOptions();
	return (
		<Stack screenOptions={headerOptions}>
			<Stack.Screen name="index" options={MESSAGE_OPTIONS} />
			<Stack.Screen name="need-help" options={HELP_OPTIONS} />
			<Stack.Protected guard={useKeptForHelp(useSavedChatsOpen())}>
				<Stack.Screen name="saved-chats" options={MESSAGE_OPTIONS} />
			</Stack.Protected>
		</Stack>
	);
}
