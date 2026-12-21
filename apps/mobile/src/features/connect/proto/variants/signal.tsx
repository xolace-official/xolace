// PROTOTYPE (throwaway, #1275). B · Signal folders. Folder chips (All, Unread, Requests) under a
// small title; announcements are a pinned row under a "Pinned" header; a request row never shows
// content and opens a thread-shaped request with Signal's answer bar; archived is the last row;
// finding a Xolacer is a floating button. Rows: count pills, ticks, "You:" previews.
import { router, Stack } from "expo-router";
import { Alert, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { XolaceMark } from "../../parts/xolacer-avatar";
import { EmptyNote, openChat, ProtoList, Skeleton } from "../parts/list-shell";
import { MutedGlyph, PreviewLine, ProtoAvatar, Ticks } from "../parts/row-bits";
import { RowMenu } from "../parts/row-menu";
import { SwipeRow } from "../parts/swipe-row";
import { type ProtoChat, sortChats, whenOf } from "../proto-model";
import {
	actions,
	type ProtoConnectState,
	useProtoConnect,
	visibleChats,
} from "../use-proto-connect";

type Folder = "all" | "unread" | "requests";

function slice(s: ProtoConnectState): ProtoChat[] {
	const live = sortChats(visibleChats(s)).filter((c) => !c.archived);
	const folder = (s.filter === "archived" ? "all" : s.filter) as Folder;
	if (folder === "unread") {
		return live.filter((c) => c.unread > 0);
	}
	if (folder === "requests") {
		return live.filter((c) => c.status === "incoming");
	}
	return live;
}

export function SignalConnect() {
	const s = useProtoConnect();
	const rows = slice(s);
	const archived = visibleChats(s).filter((c) => c.archived).length;
	const requests = visibleChats(s).filter(
		(c) => c.status === "incoming"
	).length;
	const insets = useSafeAreaInsets();
	const ink = useTokenColor("accent-foreground");
	return (
		<>
			<Stack.Screen
				options={{
					headerLargeTitle: false,
					title: s.offline ? "Connecting…" : "Connect",
				}}
			/>
			<Stack.Toolbar placement="right">
				<Stack.Toolbar.Menu
					accessibilityLabel="More"
					icon="ellipsis"
					title="Connect"
				>
					<Stack.Toolbar.MenuAction
						icon="checkmark.message"
						onPress={() => {
							for (const c of s.chats) {
								actions.markRead(c.id, true);
							}
						}}
					>
						Mark all read
					</Stack.Toolbar.MenuAction>
					<Stack.Toolbar.MenuAction
						icon="archivebox"
						onPress={() => router.push("/connect/archived?variant=signal")}
					>
						Archived chats
					</Stack.Toolbar.MenuAction>
					<Stack.Toolbar.MenuAction
						icon="sparkles"
						onPress={() => actions.setStage("intro")}
					>
						What's new in chat
					</Stack.Toolbar.MenuAction>
				</Stack.Toolbar.Menu>
			</Stack.Toolbar>
			<ProtoList
				footer={
					s.loading ? (
						<Skeleton />
					) : (
						<>
							{rows.length === 0 && s.filter === "all" ? (
								<EmptyNote
									body="Tap the pencil to find a Xolacer. Your chats with them live here."
									title="No chats yet"
								/>
							) : null}
							{rows.length === 0 && s.filter !== "all" ? (
								<AppText
									center
									className="py-14"
									color="muted"
									variant="callout"
								>
									{s.filter === "unread"
										? "No unread chats"
										: "No requests right now"}
								</AppText>
							) : null}
							{archived > 0 && s.filter === "all" ? (
								<ArchivedRow count={archived} />
							) : null}
						</>
					)
				}
				header={
					<>
						<Folders requests={requests} />
						{s.filter === "all" && !s.loading ? <AnnouncementsRow /> : null}
						{s.filter === "all" && !s.loading && rows.length > 0 ? (
							<Section label="Chats" />
						) : null}
					</>
				}
				renderRow={(c) => <SignalRow chat={c} />}
				rows={s.loading ? [] : rows}
			/>
			<GlassButton
				accessibilityLabel="Find a Xolacer"
				className="absolute right-5 size-14 items-center justify-center"
				fill="accent"
				onPress={actions.openRoster}
				style={{ bottom: insets.bottom + 120 }}
			>
				<Icon color={ink} name="square.and.pencil" size={22} />
			</GlassButton>
		</>
	);
}

function Folders({ requests }: { requests: number }) {
	const { filter } = useProtoConnect();
	const chips: { key: Folder; label: string; count?: number }[] = [
		{ key: "all", label: "All" },
		{ key: "unread", label: "Unread" },
		{ count: requests, key: "requests", label: "Requests" },
	];
	return (
		<ScrollView
			contentContainerClassName="gap-2 px-4 pt-1 pb-3"
			horizontal
			showsHorizontalScrollIndicator={false}
		>
			{chips.map((c) => {
				const on =
					filter === c.key || (c.key === "all" && filter === "archived");
				return (
					<PressScale
						className={cn(
							"flex-row items-center gap-1.5 rounded-full px-3.5 py-1.5",
							on ? "bg-foreground" : "bg-surface-secondary"
						)}
						key={c.key}
						onPress={() => actions.setFilter(c.key)}
					>
						<AppText
							color={on ? "background" : "foreground"}
							variant="detail"
							weight="semibold"
						>
							{c.label}
						</AppText>
						{c.count ? (
							<View className="min-w-4.5 items-center rounded-full bg-accent px-1.5">
								<AppText
									color="accentForeground"
									variant="caption"
									weight="semibold"
								>
									{c.count}
								</AppText>
							</View>
						) : null}
					</PressScale>
				);
			})}
		</ScrollView>
	);
}

function Section({ label }: { label: string }) {
	return (
		<AppText
			className="px-4 pt-3 pb-1"
			color="muted"
			variant="caption"
			weight="semibold"
		>
			{label}
		</AppText>
	);
}

function AnnouncementsRow() {
	const { announcements, announcementsUnread } = useProtoConnect();
	const [latest] = announcements;
	const accent = useTokenColor("accent");
	const muted = useTokenColor("muted");
	return (
		<>
			<Section label="Pinned" />
			<PressScale
				className="flex-row items-center gap-3 px-4 py-2.5"
				onPress={() => {
					actions.readAnnouncements();
					Alert.alert(
						"Announcements",
						"Opens announcements (not in this prototype)."
					);
				}}
			>
				<View className="size-[52px] items-center justify-center">
					<XolaceMark />
				</View>
				<View className="min-w-0 flex-1 gap-0.5">
					<View className="flex-row items-center gap-1">
						<AppText variant="subhead" weight="semibold">
							Xolace
						</AppText>
						<Icon color={accent} name="checkmark.seal.fill" size={13} />
						<View className="flex-1" />
						<Icon color={muted} name="pin.fill" size={11} />
						<AppText
							color={announcementsUnread ? "accentInk" : "muted"}
							variant="caption"
						>
							{latest ? whenOf(latest.at, Date.now()) : ""}
						</AppText>
					</View>
					<View className="flex-row items-center gap-2">
						<AppText
							className="flex-1"
							color="muted"
							numberOfLines={2}
							variant="detail"
						>
							{latest?.title}: {latest?.text}
						</AppText>
						{announcementsUnread ? (
							<View className="size-2.5 rounded-full bg-accent" />
						) : null}
					</View>
				</View>
			</PressScale>
		</>
	);
}

function ArchivedRow({ count }: { count: number }) {
	return (
		<PressScale
			className="items-center py-5"
			onPress={() => router.push("/connect/archived?variant=signal")}
		>
			<AppText color="muted" variant="detail" weight="semibold">
				Archived chats ({count}) ›
			</AppText>
		</PressScale>
	);
}

export function SignalRow({ chat }: { chat: ProtoChat }) {
	const quiet = chat.muted !== null;
	const unread = chat.unread > 0;
	const request = chat.status === "incoming";
	return (
		<SwipeRow
			leading={
				request
					? []
					: [
							{
								icon: unread ? "message" : "message.badge",
								key: "read",
								label: unread ? "Read" : "Unread",
								onPress: () => actions.markRead(chat.id, unread),
								tone: "accent",
							},
						]
			}
			trailing={
				request
					? []
					: [
							{
								icon: chat.archived ? "tray.and.arrow.up" : "archivebox",
								key: "archive",
								label: chat.archived ? "Unarchive" : "Archive",
								onPress: () => actions.archive(chat.id, !chat.archived),
								tone: "accent",
							},
							{
								icon: quiet ? "bell" : "bell.slash",
								key: "mute",
								label: quiet ? "Unmute" : "Mute",
								onPress: () => actions.mute(chat.id, quiet ? null : "on"),
								tone: "ember",
							},
						]
			}
		>
			<RowMenu chat={chat} onPress={() => openChat(chat)}>
				<View className="flex-row items-center gap-3 bg-background px-4 py-2.5">
					<ProtoAvatar chat={chat} dim={chat.status === "ended"} />
					<View className="min-w-0 flex-1 gap-0.5">
						<View className="flex-row items-center gap-1.5">
							<AppText
								className="shrink"
								numberOfLines={1}
								variant="subhead"
								weight="semibold"
							>
								{chat.name}
							</AppText>
							{quiet ? <MutedGlyph /> : null}
							<View className="flex-1" />
							<AppText
								color={unread && !quiet ? "accentInk" : "muted"}
								variant="caption"
								weight={unread && !quiet ? "semibold" : undefined}
							>
								{whenOf(chat.at, Date.now())}
							</AppText>
						</View>
						<View className="flex-row items-center gap-2">
							<View className="flex-1">
								{request ? (
									<AppText color="accentInk" variant="detail" weight="medium">
										Request · {chat.request?.origin}
									</AppText>
								) : (
									<PreviewLine bold={unread && !quiet} chat={chat} you />
								)}
							</View>
							<Ticks chat={chat} />
							{unread || request ? (
								<View
									className={cn(
										"min-w-5 items-center rounded-full px-1.5 py-px",
										quiet ? "bg-muted/50" : "bg-accent"
									)}
								>
									<AppText
										color="accentForeground"
										variant="caption"
										weight="semibold"
									>
										{request ? "1" : chat.unread}
									</AppText>
								</View>
							) : null}
						</View>
					</View>
				</View>
			</RowMenu>
		</SwipeRow>
	);
}
