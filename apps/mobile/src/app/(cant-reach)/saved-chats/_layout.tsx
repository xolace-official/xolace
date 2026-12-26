import ArrowBack from "@expo/material-symbols/arrow_back.xml";
import { Stack } from "expo-router";
import { goBack } from "@/components/shared/back-button";
import { AppLockCover } from "@/features/app-lock/app-lock-cover";
import { AppLockData } from "@/features/app-lock/app-lock-data";
import { lockHelp } from "@/features/care/help/panel/lock-help";
import { useChatOwner } from "@/features/chat/cache/chat-store";
import { COPY } from "@/features/chat/copy";
import { offlineScreens } from "@/features/chat/saved/screens";
import { useSavedHost } from "@/features/chat/saved/use-saved-chats";
import { useLaunchRevealed } from "@/features/launch/launch-store";
import {
	CantReachHelp,
	useKeptForHelp,
} from "@/features/launch/use-cant-reach-help";
import { useHeaderOptions } from "@/lib/header-options";
import { usePrivateScreens } from "@/lib/screen-privacy/use-private-screens";

const help = (close: () => void) => (
	<CantReachHelp>{lockHelp(close)}</CantReachHelp>
);

/** An open chat is kept from screenshots and recents while the lock is on, as when signed in. */
function PrivateScreens() {
	usePrivateScreens(offlineScreens, "(cant-reach)");
	return null;
}

/**
 * The chats this phone has, opened from the message that Xolace can't be reached. Nobody has
 * confirmed who is signed in, so they are behind the app lock of whoever's chats they are, and
 * only chats open: the rest of the app stays shut.
 */
export default function SavedChatsLayout() {
	const small = useHeaderOptions("small");
	const launchCoverUp = !useLaunchRevealed();
	useSavedHost();
	return (
		<AppLockData userId={useKeptForHelp(useChatOwner())}>
			<PrivateScreens />
			<AppLockCover help={help} launchCoverUp={launchCoverUp}>
				<Stack screenOptions={small}>
					<Stack.Screen name="index" options={{ title: COPY.title }}>
						{/* The first in its own stack, so no native back button leads out of it. */}
						<Stack.Toolbar placement="left">
							<Stack.Toolbar.Button
								accessibilityLabel={COPY.header.back}
								icon={
									process.env.EXPO_OS === "ios" ? "chevron.left" : ArrowBack
								}
								onPress={goBack}
							/>
						</Stack.Toolbar>
					</Stack.Screen>
					<Stack.Screen name="[conversationId]" />
				</Stack>
			</AppLockCover>
		</AppLockData>
	);
}
