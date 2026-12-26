import Drafts from "@expo/material-symbols/drafts.xml";
import EditSquare from "@expo/material-symbols/edit_square.xml";
import Inbox from "@expo/material-symbols/inbox.xml";
import Mail from "@expo/material-symbols/mail.xml";
import MarkEmailUnread from "@expo/material-symbols/mark_email_unread.xml";
import { isLiquidGlassAvailable } from "expo-glass-effect";
import { Stack } from "expo-router";
import { LETTERS } from "../copy";
import type { ConnectCard } from "./connect-card-data";

const IOS = process.env.EXPO_OS === "ios";
const COPY = LETTERS.connect;
/** Before iOS 26 a header button shows no badge, and Android's sits off the icon: the icon has it. */
const BADGE = isLiquidGlassAvailable();
const WAITING = BADGE ? "envelope" : "envelope.badge";
const OPENED = { android: "drafts", ios: "envelope.open" } as const;

/**
 * Letters in Connect's header once Chat v1 has the screen. A plain function, not a component:
 * `Stack.Toolbar` reads its children, and takes only its own elements.
 */
export function lettersMenu({ actions, state }: ConnectCard) {
	const { optIn, unopenedId } = state.status;
	const receives = optIn === "yes";
	const symbol = unopenedId ? WAITING : "envelope";
	const drawable = unopenedId ? MarkEmailUnread : Mail;
	return (
		<Stack.Toolbar.Menu
			accessibilityLabel={unopenedId ? COPY.waiting : LETTERS.title}
			icon={IOS ? symbol : drawable}
			separateBackground
			title={LETTERS.title}
		>
			{unopenedId && BADGE ? <Stack.Toolbar.Badge /> : null}
			{unopenedId ? (
				<Stack.Toolbar.MenuAction
					icon={IOS ? OPENED.ios : Drafts}
					onPress={() => actions.openLetter(unopenedId)}
					subtitle={COPY.openBody}
				>
					{COPY.open}
				</Stack.Toolbar.MenuAction>
			) : null}
			<Stack.Toolbar.MenuAction
				icon={IOS ? "square.and.pencil" : EditSquare}
				onPress={actions.openWrite}
				subtitle={COPY.writeBody}
			>
				{LETTERS.hub.write}
			</Stack.Toolbar.MenuAction>
			<Stack.Toolbar.MenuAction
				icon={IOS ? "tray" : Inbox}
				onPress={actions.openLetters}
			>
				{COPY.yours}
			</Stack.Toolbar.MenuAction>
			<Stack.Toolbar.Menu inline title="">
				<Stack.Toolbar.MenuAction
					isOn={receives}
					onPress={() => actions.answerOffer(receives ? "no" : "yes")}
					subtitle={COPY.receiveBody}
				>
					{COPY.receive}
				</Stack.Toolbar.MenuAction>
			</Stack.Toolbar.Menu>
		</Stack.Toolbar.Menu>
	);
}

/** The row above the chats while a letter waits to be opened. */
export function letterNotices({ actions, state }: ConnectCard) {
	const { unopenedId } = state.status;
	return unopenedId
		? [
				{
					...COPY.arrived,
					icon: OPENED,
					onPress: () => actions.openLetter(unopenedId),
				},
			]
		: [];
}
