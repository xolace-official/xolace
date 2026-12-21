// PROTOTYPE (throwaway, #1275). C · Today, refined. Today's structure kept: Chats / Xolacers
// segments (the roster is the second segment), the letters card on top, announcements as the
// first row, the archived row up top, status chips. Redrawn to the iMessage bar, and a request
// opens in place: the row expands into the request card, tips folded behind a disclosure.
import { router, Stack } from "expo-router";
import { type ReactNode, useState } from "react";
import { Alert, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { Segmented } from "@/components/shared/segmented";
import { useTokenColor } from "@/lib/use-token-color";
import { DIRECTORY } from "../../dev/fixtures";
import { StatusChip } from "../../parts/chips";
import { XolaceMark } from "../../parts/xolacer-avatar";
import { Roster, RosterFilters } from "../../roster/roster";
import { filterChips, rosterCards } from "../../roster/roster-model";
import { EmptyNote, openChat, ProtoList, Skeleton } from "../parts/list-shell";
import { RequestButtons, SafetyTips } from "../parts/request-card";
import { MutedGlyph, PreviewLine, ProtoAvatar } from "../parts/row-bits";
import { RowMenu } from "../parts/row-menu";
import { SwipeRow } from "../parts/swipe-row";
import { type ProtoChat, sortChats, whenOf } from "../proto-model";
import { actions, useProtoConnect, visibleChats } from "../use-proto-connect";

type Seg = "chats" | "xolacers";
const SEGMENTS: { id: Seg; label: string }[] = [
	{ id: "chats", label: "Chats" },
	{ id: "xolacers", label: "Xolacers" },
];

const CHIP = {
	ended: { label: "Ended", tone: "neutral" },
	incoming: { label: "New request", tone: "accent" },
	open: { label: "Talking", tone: "talking" },
	requested: { label: "Waiting", tone: "waiting" },
	resting: { label: "Resting", tone: "neutral" },
} as const;

export function TodayConnect({ letters }: { letters: ReactNode }) {
	const s = useProtoConnect();
	const [seg, setSeg] = useState<Seg>("chats");
	const [filter, setFilter] = useState<string | null>(null);
	const all = sortChats(visibleChats(s));
	// Requests first: they lapse, and nothing else here does.
	const rows = [
		...all.filter((c) => !c.archived && c.status === "incoming"),
		...all.filter((c) => !c.archived && c.status !== "incoming"),
	];
	const archived = all.filter((c) => c.archived).length;
	const roster = {
		cards: rosterCards(DIRECTORY, [], filter, null),
		filter,
		filters: filterChips(DIRECTORY, filter),
	};
	return (
		<>
			<Stack.Screen
				options={{
					headerLargeTitle: false,
					title: s.offline ? "Connecting…" : "Connect",
				}}
			/>
			<Stack.Toolbar placement="right">
				<Stack.Toolbar.Button
					accessibilityLabel="What's new in chat"
					icon="sparkles"
					onPress={() => actions.setStage("intro")}
				/>
			</Stack.Toolbar>
			<ProtoList
				footer={
					seg === "xolacers" ? (
						<View className="px-4">
							<Roster
								onFilter={setFilter}
								onOpen={(c) =>
									Alert.alert(c.name, "Opens their profile and the ask flow.")
								}
								roster={roster}
							/>
						</View>
					) : s.loading ? (
						<Skeleton />
					) : rows.length === 0 ? (
						<EmptyNote
							body="When you message a Xolacer, it'll live here."
							title="No conversations yet"
						/>
					) : null
				}
				header={
					<View className="gap-3 px-4 pt-2 pb-1">
						{letters}
						<Segmented
							onChange={(v: Seg) => setSeg(v)}
							options={SEGMENTS}
							value={seg}
						/>
						{seg === "xolacers" ? (
							<RosterFilters onFilter={setFilter} roster={roster} />
						) : null}
						{seg === "chats" && archived > 0 ? (
							<PressScale
								className="flex-row items-center gap-2 py-1"
								onPress={() => router.push("/connect/archived?variant=today")}
							>
								<AppText color="muted" variant="detail" weight="semibold">
									Archived · {archived}
								</AppText>
							</PressScale>
						) : null}
						{seg === "chats" && !s.loading ? <ChannelRow /> : null}
					</View>
				}
				renderRow={(c) => <TodayRow chat={c} />}
				rows={seg === "chats" && !s.loading ? rows : []}
			/>
		</>
	);
}

function ChannelRow() {
	const { announcements, announcementsUnread } = useProtoConnect();
	const [latest] = announcements;
	const accent = useTokenColor("accent");
	return (
		<PressScale
			className="flex-row items-center gap-3 py-2.5"
			onPress={() => {
				actions.readAnnouncements();
				Alert.alert(
					"Announcements",
					"Opens announcements (not in this prototype)."
				);
			}}
		>
			<XolaceMark />
			<View className="min-w-0 flex-1 gap-0.5">
				<View className="flex-row items-center gap-1.25">
					<AppText variant="subhead" weight="semibold">
						Xolace
					</AppText>
					<Icon color={accent} name="checkmark.seal.fill" size={14} />
					<View className="flex-1" />
					<AppText color="muted" variant="caption">
						{latest ? whenOf(latest.at, Date.now()) : ""}
					</AppText>
				</View>
				<View className="flex-row items-center gap-2">
					<AppText
						className="flex-1"
						color="muted"
						numberOfLines={1}
						variant="detail"
					>
						{latest?.title}
					</AppText>
					{announcementsUnread ? (
						<View className="size-2 rounded-full bg-accent" />
					) : null}
				</View>
			</View>
		</PressScale>
	);
}

export function TodayRow({ chat }: { chat: ProtoChat }) {
	const [open, setOpen] = useState(false);
	const quiet = chat.muted !== null;
	const chip = CHIP[chat.status as keyof typeof CHIP];
	const request = chat.status === "incoming";
	const body = (
		<View className="flex-row items-center gap-3 bg-background py-3">
			<ProtoAvatar
				chat={chat}
				dim={quiet || chat.status === "ended"}
				size={48}
			/>
			<View className="min-w-0 flex-1 gap-0.75">
				<View className="flex-row items-center gap-1.75">
					<AppText
						className="shrink"
						color={quiet ? "muted" : "foreground"}
						numberOfLines={1}
						variant="subhead"
						weight="semibold"
					>
						{chat.name}
					</AppText>
					{chip && chat.status !== "open" ? (
						<StatusChip label={chip.label} tone={chip.tone} />
					) : null}
					{quiet ? <MutedGlyph /> : null}
				</View>
				<PreviewLine chat={chat} lines={1} you />
			</View>
			<View className="items-end gap-1.5">
				<AppText color="muted" variant="caption">
					{whenOf(chat.at, Date.now())}
				</AppText>
				{chat.unread > 0 ? (
					<View
						className={
							quiet
								? "rounded-full bg-muted/40 px-1.5"
								: "rounded-full bg-accent px-1.5"
						}
					>
						<AppText
							color="accentForeground"
							variant="caption"
							weight="semibold"
						>
							{chat.unread}
						</AppText>
					</View>
				) : null}
			</View>
		</View>
	);
	if (request) {
		return (
			<View className="mx-4 mb-2 rounded-card border border-accent/25 bg-accent-wash/60 px-3">
				<PressScale onPress={() => setOpen((o) => !o)}>{body}</PressScale>
				{open ? (
					<View className="gap-3 pb-3">
						<AppText color="muted" variant="caption">
							{chat.request?.expiresIn}. They won't know you've read this until
							you answer.
						</AppText>
						<SafetyTips collapsible />
						<RequestButtons chat={chat} />
					</View>
				) : null}
			</View>
		);
	}
	return (
		<SwipeRow
			trailing={[
				{
					icon: quiet ? "bell" : "bell.slash",
					key: "mute",
					label: quiet ? "Unmute" : "Mute",
					onPress: () => actions.mute(chat.id, quiet ? null : "on"),
					tone: "quiet",
				},
				{
					icon: chat.archived ? "tray.and.arrow.up" : "archivebox",
					key: "archive",
					label: chat.archived ? "Unarchive" : "Archive",
					onPress: () => actions.archive(chat.id, !chat.archived),
					tone: "accent",
				},
			]}
		>
			<RowMenu chat={chat} onPress={() => openChat(chat)}>
				<View className="bg-background px-4">{body}</View>
			</RowMenu>
		</SwipeRow>
	);
}
