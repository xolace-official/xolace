// PROTOTYPE (throwaway, #1290). A stand-in for Connect's variant D: two chats and the
// request, in D's row shape. Where the request lives is the take's question:
// - A, B: a row in the list, with the status word on the right. A opens the profile,
//   B the request's own thread.
// - C: no row until it's a chat. A strip pinned over the list says how the request stands.
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../parts/xolacer-avatar";
import { LEFT_TO_ANSWER } from "../seeker-fixtures";
import {
	actions,
	type SeekerState,
	type Take,
	useSeeker,
	xolacerOf,
} from "../use-seeker-proto";
import { openThread } from "./bits";
import { WaitingStrip } from "./waiting-strip";

const OTHERS = [
	{
		id: "tunde",
		line: "That sounds like a lot. What helped last time?",
		name: "Tunde",
		unread: 1,
		when: "9:41",
		word: null,
	},
	{
		id: "efua",
		line: "Efua rested this chat. Pick it back up anytime.",
		name: "Efua",
		unread: 0,
		when: "Monday",
		word: "Resting",
	},
];

/** The request's row: what it says and where a tap goes, per status. */
function requestRow(s: SeekerState, take: Take) {
	const r = s.request;
	if (!r) {
		return null;
	}
	const x = xolacerOf(r.xolacerId);
	const lines = {
		accepted: {
			line: `${x.name} accepted. Say hello.`,
			strong: true,
			word: null,
		},
		declined: {
			line: `${x.name} couldn't take this one on`,
			strong: false,
			word: "Not now",
		},
		expired: {
			line: "No answer in 2 days. Ask again?",
			strong: false,
			word: "Expired",
		},
		requested: {
			line: `Request sent · ${LEFT_TO_ANSWER} to answer`,
			strong: false,
			word: "Waiting",
		},
	}[r.status];
	const press = () => {
		if (r.status === "accepted") {
			openThread(take);
			return;
		}
		actions.go(take === "b" ? "request" : "profile", x.id);
	};
	return {
		...lines,
		id: x.id,
		name: x.name,
		press,
		unread: r.status === "accepted" ? 1 : 0,
		when: "now",
	};
}

function Row({
	id,
	name,
	line,
	when,
	word,
	unread,
	strong,
	onPress,
}: {
	id: string;
	name: string;
	line: string;
	when: string;
	word: string | null;
	unread: number;
	strong?: boolean;
	onPress: () => void;
}) {
	const quiet = word !== null && !strong;
	return (
		<PressScale
			className={cn(
				"flex-row items-center gap-3 px-4 py-2.5",
				unread > 0 && "bg-accent/5"
			)}
			onPress={onPress}
		>
			<XolacerAvatar id={id} muted={quiet} name={name} size={52} />
			<View className="flex-1 gap-0.5 border-separator border-b pb-2.5">
				<View className="flex-row items-center gap-2">
					<AppText className="flex-1" variant="subhead" weight="semibold">
						{name}
					</AppText>
					{word ? (
						<AppText color="subtle" variant="caption" weight="semibold">
							{word}
						</AppText>
					) : null}
					<AppText color="muted" variant="caption">
						{when}
					</AppText>
				</View>
				<View className="flex-row items-center gap-2">
					<AppText
						className={cn("flex-1", quiet && "italic")}
						color={unread > 0 ? "foreground" : "muted"}
						numberOfLines={2}
						variant="footnote"
					>
						{line}
					</AppText>
					{unread > 0 ? (
						<View className="h-2.5 w-2.5 rounded-full bg-accent" />
					) : null}
				</View>
			</View>
		</PressScale>
	);
}

export function ConnectMini({ take }: { take: Take }) {
	const s = useSeeker();
	const insets = useSafeAreaInsets();
	const onAccent = useTokenColor("accent-foreground");
	const req =
		(take === "c" || take === "d") && s.request?.status !== "accepted"
			? null
			: requestRow(s, take);
	return (
		<View className="flex-1 bg-background">
			<ScrollView
				contentContainerStyle={{
					paddingBottom: 160,
					paddingTop: insets.top + 12,
				}}
			>
				<AppText className="px-4 pb-3" variant="title">
					Connect
				</AppText>
				{take === "c" || take === "d" ? <WaitingStrip /> : null}
				{req ? <Row {...req} onPress={req.press} /> : null}
				{OTHERS.map((o) => (
					<Row key={o.id} {...o} onPress={() => undefined} />
				))}
			</ScrollView>
			<GlassButton
				className="absolute right-5 h-14 w-14 items-center justify-center rounded-full"
				fill="accent"
				onPress={() => actions.go("roster")}
				style={{ bottom: insets.bottom + 92 }}
			>
				<Icon
					color={onAccent}
					name={{ android: "person_search", ios: "person.badge.plus" }}
					size={22}
				/>
			</GlassButton>
		</View>
	);
}
