// PROTOTYPE (throwaway, #1275). A · iMessage list. Large title and search; announcements pinned
// as a circle with their latest line in a bubble above it; a filter menu (All, Unread, Requests,
// Archived) in place of tabs; requests surface as one count row (Bluesky's pill); finding a
// Xolacer is the compose button. Rows: blue dot gutter, 2-line preview, time and chevron.
import { Stack } from "expo-router";
import { useState } from "react";
import { Alert, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { XolaceMark } from "../../parts/xolacer-avatar";
import { EmptyNote, openChat, ProtoList, Skeleton } from "../parts/list-shell";
import { MutedGlyph, PreviewLine, ProtoAvatar } from "../parts/row-bits";
import { RowMenu } from "../parts/row-menu";
import { SwipeRow } from "../parts/swipe-row";
import {
	type ProtoChat,
	previewOf,
	sortChats,
	statusWord,
	whenOf,
} from "../proto-model";
import {
	actions,
	type ProtoConnectState,
	useProtoConnect,
	visibleChats,
} from "../use-proto-connect";

const FILTERS = [
	{ icon: "bubble.left.and.bubble.right", key: "all", label: "All chats" },
	{ icon: "message.badge", key: "unread", label: "Unread" },
	{ icon: "person.badge.plus", key: "requests", label: "Requests" },
	{ icon: "archivebox", key: "archived", label: "Archived" },
] as const;

function slice(s: ProtoConnectState, q: string): ProtoChat[] {
	const all = sortChats(visibleChats(s));
	const byFilter = {
		all: all.filter((c) => !c.archived && c.status !== "incoming"),
		archived: all.filter((c) => c.archived),
		requests: all.filter((c) => c.status === "incoming"),
		unread: all.filter((c) => !c.archived && c.unread > 0),
	}[s.filter];
	const needle = q.trim().toLowerCase();
	return needle
		? byFilter.filter((c) =>
				`${c.name} ${previewOf(c, { you: false }).text}`
					.toLowerCase()
					.includes(needle)
			)
		: byFilter;
}

export function IMessageConnect() {
	const s = useProtoConnect();
	const [q, setQ] = useState("");
	const rows = slice(s, q);
	const requests = visibleChats(s).filter(
		(c) => c.status === "incoming"
	).length;
	const filter = FILTERS.find((f) => f.key === s.filter) ?? FILTERS[0];
	return (
		<>
			<Stack.Screen
				options={{
					headerLargeTitle: true,
					title: s.offline
						? "Connecting…"
						: filter.key === "all"
							? "Connect"
							: filter.label,
				}}
			/>
			<Stack.SearchBar
				onChangeText={(e) => setQ(e.nativeEvent.text)}
				placeholder="Search"
			/>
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
				<Stack.Toolbar.Button
					accessibilityLabel="Find a Xolacer"
					icon="square.and.pencil"
					onPress={actions.openRoster}
				/>
			</Stack.Toolbar>
			<ProtoList
				footer={
					s.loading ? (
						<Skeleton />
					) : rows.length === 0 ? (
						<Empty filter={s.filter} />
					) : s.filter === "all" ? null : (
						<PressScale
							className="items-center py-6"
							onPress={() => actions.setFilter("all")}
						>
							<AppText color="accentInk" variant="callout" weight="semibold">
								Show all chats
							</AppText>
						</PressScale>
					)
				}
				header={
					s.filter === "all" && !s.loading && !q ? (
						<>
							<Pinned />
							{requests > 0 ? <RequestsRow count={requests} /> : null}
						</>
					) : null
				}
				renderRow={(c) => <IMessageRow chat={c} />}
				rows={s.loading ? [] : rows}
			/>
		</>
	);
}

function Empty({ filter }: { filter: ProtoConnectState["filter"] }) {
	if (filter === "all") {
		return (
			<EmptyNote
				body="Ask a Xolacer to talk. Your chats with them live here."
				title="No chats yet"
			/>
		);
	}
	return (
		<View className="items-center gap-3 py-16">
			<AppText color="muted" variant="callout">
				{filter === "archived"
					? "Nothing archived"
					: filter === "unread"
						? "No unread chats"
						: "No requests"}
			</AppText>
			<PressScale onPress={() => actions.setFilter("all")}>
				<AppText color="accentInk" variant="callout" weight="semibold">
					Show all chats
				</AppText>
			</PressScale>
		</View>
	);
}

/** iMessage's pinned conversation: a big circle, its newest line in a bubble over it. */
function Pinned() {
	const { announcements, announcementsUnread } = useProtoConnect();
	const [latest] = announcements;
	return (
		<PressScale
			className="items-center gap-1.5 pt-2 pb-4"
			onPress={() => {
				actions.readAnnouncements();
				Alert.alert(
					"Announcements",
					"Opens announcements (not in this prototype)."
				);
			}}
		>
			{announcementsUnread && latest ? (
				<View className="max-w-[230px] rounded-[16px] bg-surface-secondary px-3 py-2">
					<AppText color="muted" numberOfLines={2} variant="caption">
						{latest.text}
					</AppText>
				</View>
			) : null}
			<View
				className={cn(
					"rounded-full p-[3px]",
					announcementsUnread && "border-2 border-accent"
				)}
			>
				<View className="scale-[1.45] p-3">
					<XolaceMark />
				</View>
			</View>
			<AppText color="muted" variant="caption" weight="medium">
				Announcements
			</AppText>
		</PressScale>
	);
}

function RequestsRow({ count }: { count: number }) {
	const accent = useTokenColor("accent");
	const muted = useTokenColor("muted");
	return (
		<PressScale
			className="mx-4 mb-2 flex-row items-center gap-3 rounded-card bg-accent-wash px-4 py-3"
			onPress={() => actions.setFilter("requests")}
		>
			<Icon color={accent} name="person.badge.plus" size={20} />
			<AppText className="flex-1" variant="subhead" weight="semibold">
				{count} {count === 1 ? "person wants" : "people want"} to talk
			</AppText>
			<Icon color={muted} name="chevron.right" size={13} />
		</PressScale>
	);
}

export function IMessageRow({ chat }: { chat: ProtoChat }) {
	const muted = useTokenColor("muted");
	const quiet = chat.muted !== null;
	const word = statusWord(chat);
	return (
		<SwipeRow
			leading={
				chat.status === "incoming"
					? []
					: [
							{
								icon: chat.unread > 0 ? "message" : "message.badge",
								key: "read",
								label: chat.unread > 0 ? "Read" : "Unread",
								onPress: () => actions.markRead(chat.id, chat.unread > 0),
								tone: "accent",
							},
						]
			}
			trailing={
				chat.status === "incoming"
					? []
					: [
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
								tone: "ember",
							},
						]
			}
		>
			<RowMenu chat={chat} onPress={() => openChat(chat)}>
				<View className="flex-row items-center bg-background py-2.5 pr-4">
					<View className="w-6 items-center">
						{chat.unread > 0 || chat.status === "incoming" ? (
							<View
								className={cn(
									"size-2.5 rounded-full",
									quiet ? "bg-muted/60" : "bg-accent"
								)}
							/>
						) : null}
					</View>
					<ProtoAvatar chat={chat} dim={chat.status === "ended"} />
					<View className="ml-3 min-w-0 flex-1 gap-0.5 self-stretch border-separator border-b pb-2.5">
						<View className="flex-row items-center gap-1.5">
							<AppText
								className="shrink"
								numberOfLines={1}
								variant="subhead"
								weight="semibold"
							>
								{chat.name}
							</AppText>
							{word ? (
								<AppText color="muted" variant="caption">
									· {word}
								</AppText>
							) : null}
							<View className="flex-1" />
							{quiet ? <MutedGlyph /> : null}
							<AppText color="muted" variant="detail">
								{whenOf(chat.at, Date.now())}
							</AppText>
							<Icon color={muted} name="chevron.right" size={11} />
						</View>
						<PreviewLine chat={chat} you={false} />
					</View>
				</View>
			</RowMenu>
		</SwipeRow>
	);
}
