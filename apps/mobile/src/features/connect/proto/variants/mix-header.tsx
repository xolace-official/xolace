// PROTOTYPE (throwaway, #1275). D's header buttons. Left: the filter menu. Right, each in its
// own glass (separateBackground, as rakazo splits its capsule): Letters, which was a card above the
// list, as a menu with a badge dot when a letter waits; and for a Xolacer their own profile
// (moon when paused) as a menu: see, edit, pause.
import { router, Stack } from "expo-router";
import { Alert } from "react-native";
import {
	actions,
	type ProtoConnectState,
	useProtoConnect,
} from "../use-proto-connect";

export const FILTERS = [
	{ icon: "bubble.left.and.bubble.right", key: "all", label: "All chats" },
	{ icon: "message.badge", key: "unread", label: "Unread" },
	{ icon: "person.crop.circle.badge.plus", key: "requests", label: "Requests" },
] as const;

const later = (what: string) =>
	Alert.alert(what, "Opens the real screen (not in this prototype).");

export function MixHeader({ requests }: { requests: number }) {
	const s = useProtoConnect();
	return (
		<>
			<Stack.Toolbar placement="left">
				<Stack.Toolbar.Menu
					accessibilityLabel="Filter"
					icon="line.3.horizontal.decrease"
					title="Show"
				>
					{FILTERS.map((f) => (
						<Stack.Toolbar.MenuAction
							icon={f.icon}
							isOn={s.filter === f.key}
							key={f.key}
							onPress={() => actions.setFilter(f.key)}
						>
							{f.key === "requests" && requests > 0
								? `${f.label} (${requests})`
								: f.label}
						</Stack.Toolbar.MenuAction>
					))}
					<Stack.Toolbar.MenuAction
						icon="sparkles"
						onPress={() => actions.setStage("intro")}
					>
						What's new in chat
					</Stack.Toolbar.MenuAction>
				</Stack.Toolbar.Menu>
			</Stack.Toolbar>
			<Stack.Toolbar placement="right">
				{s.me === "xolacer" && s.published ? profileMenu(s) : null}
				{lettersMenu(s)}
			</Stack.Toolbar>
		</>
	);
}

// Plain functions, not components: Stack.Toolbar reads only its own elements as children.
function lettersMenu(s: ProtoConnectState) {
	return (
		<Stack.Toolbar.Menu
			accessibilityLabel={s.letterWaiting ? "Letters, one waiting" : "Letters"}
			icon="envelope"
			separateBackground
			title="Letters"
		>
			{s.letterWaiting ? <Stack.Toolbar.Badge /> : null}
			{s.letterWaiting ? (
				<Stack.Toolbar.MenuAction
					icon="envelope.open"
					onPress={() => {
						actions.setLetterWaiting(false);
						router.push("/letters");
					}}
					subtitle="A stranger wrote to you"
				>
					Open your letter
				</Stack.Toolbar.MenuAction>
			) : null}
			<Stack.Toolbar.MenuAction
				icon="square.and.pencil"
				onPress={() => router.push("/letters/write")}
				subtitle="A few kind lines for a stranger"
			>
				Write a letter
			</Stack.Toolbar.MenuAction>
			<Stack.Toolbar.MenuAction
				icon="tray"
				onPress={() => router.push("/letters")}
			>
				Your letters
			</Stack.Toolbar.MenuAction>
			<Stack.Toolbar.Menu inline title="">
				<Stack.Toolbar.MenuAction
					isOn={s.lettersOptIn === "on"}
					onPress={() =>
						actions.setLettersOptIn(s.lettersOptIn === "on" ? "off" : "on")
					}
					subtitle="Picked by how your sessions felt"
				>
					Receive letters
				</Stack.Toolbar.MenuAction>
			</Stack.Toolbar.Menu>
		</Stack.Toolbar.Menu>
	);
}

function profileMenu(s: ProtoConnectState) {
	return (
		<Stack.Toolbar.Menu
			accessibilityLabel={
				s.paused
					? "Your Xolacer profile, you're paused"
					: "Your Xolacer profile"
			}
			icon={s.paused ? "moon.zzz" : "person.crop.circle"}
			separateBackground
			title={s.paused ? "Paused: no new requests" : "Your Xolacer profile"}
		>
			<Stack.Toolbar.MenuAction
				icon="person.text.rectangle"
				onPress={() => later("Your profile")}
			>
				See your profile
			</Stack.Toolbar.MenuAction>
			<Stack.Toolbar.MenuAction
				icon="pencil"
				onPress={() => later("Edit profile")}
			>
				Edit profile
			</Stack.Toolbar.MenuAction>
			<Stack.Toolbar.Menu inline title="">
				<Stack.Toolbar.MenuAction
					icon={s.paused ? "play.circle" : "moon.zzz"}
					onPress={() => actions.setPaused(!s.paused)}
					subtitle={
						s.paused
							? "People can ask you to talk again"
							: "Chats you're in carry on"
					}
				>
					{s.paused ? "Resume new requests" : "Pause new requests"}
				</Stack.Toolbar.MenuAction>
			</Stack.Toolbar.Menu>
		</Stack.Toolbar.Menu>
	);
}
