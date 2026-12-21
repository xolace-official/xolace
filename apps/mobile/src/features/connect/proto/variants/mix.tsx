// PROTOTYPE (throwaway, #1275). D · Your mix, from the first round's notes: A's large title,
// search and header filter menu; WhatsApp's Archived row at the top of the list; B's rows, now
// on hairlines, with announcements as a pinned "Xolace" row; B's floating button to find a
// Xolacer; and the swipe redrawn the way iOS 26 Messages and Telegram do it. Round 2: Letters
// and a Xolacer's own profile move into the header (mix-header), with notices as top rows.
import { Stack } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { EmptyNote, ProtoList } from "../parts/list-shell";
import { type ProtoChat, previewOf, sortChats } from "../proto-model";
import {
	actions,
	type ProtoConnectState,
	useProtoConnect,
	visibleChats,
} from "../use-proto-connect";
import { ConnectingLine, UnreadBelow } from "./mix-extras";
import { FILTERS, MixHeader } from "./mix-header";
import { Notices } from "./mix-notices";
import { MixRow } from "./mix-row";
import { MixSkeleton } from "./mix-skeleton";
import { ArchivedRow, Flat, PinnedXolace, RequestsRow } from "./mix-top";
import { useMixScroll } from "./use-mix-scroll";

function slice(s: ProtoConnectState, q: string): ProtoChat[] {
	const live = sortChats(visibleChats(s)).filter((c) => !c.archived);
	let rows = live.filter((c) => c.status !== "incoming");
	if (s.filter === "unread") {
		rows = live.filter((c) => c.unread > 0 && c.status !== "incoming");
	}
	if (s.filter === "requests") {
		rows = live.filter((c) => c.status === "incoming");
	}
	const needle = q.trim().toLowerCase();
	if (!needle) {
		return rows;
	}
	return rows.filter((c) =>
		`${c.name} ${previewOf(c, { you: false }).text}`
			.toLowerCase()
			.includes(needle)
	);
}

function titleOf(s: ProtoConnectState, flat: boolean): string {
	if (s.offline && !flat) {
		return "Connecting…";
	}
	return (
		FILTERS.find((f) => f.key === s.filter && f.key !== "all")?.label ??
		"Connect"
	);
}

/** D, or E with `flat`: the same screen without hairlines, "Connecting…" under the title. */
export function MixConnect({ flat = false }: { flat?: boolean }) {
	const s = useProtoConnect();
	const [q, setQ] = useState("");
	const rows = slice(s, q);
	const { below, jump, scroll } = useMixScroll(s.loading ? [] : rows, q);
	const all = visibleChats(s);
	const archived = all.filter((c) => c.archived).length;
	const requests = all.filter((c) => c.status === "incoming").length;
	const top = s.filter === "all" && !q && !s.loading;
	const insets = useSafeAreaInsets();
	const ink = useTokenColor("accent-foreground");
	return (
		<Flat value={flat}>
			<Stack.Screen
				options={{ headerLargeTitle: true, title: titleOf(s, flat) }}
			/>
			<Stack.SearchBar
				onChangeText={(e) => setQ(e.nativeEvent.text)}
				placeholder="Search"
			/>
			<MixHeader requests={requests} />
			<ProtoList
				footer={s.loading ? null : <Footer empty={rows.length === 0} q={q} />}
				header={
					<>
						{flat && s.offline ? <ConnectingLine /> : null}
						{s.loading ? <MixSkeleton /> : null}
						{top ? (
							<>
								<Notices />
								{archived > 0 ? <ArchivedRow count={archived} /> : null}
								{requests > 0 ? <RequestsRow count={requests} /> : null}
								<PinnedXolace />
							</>
						) : null}
					</>
				}
				renderRow={(c) => <MixRow chat={c} />}
				rows={s.loading ? [] : rows}
				scroll={scroll}
			/>
			<UnreadBelow count={below} onPress={jump} />
			<GlassButton
				accessibilityLabel="Find a Xolacer"
				className="absolute right-5 size-14 items-center justify-center"
				fill="accent"
				onPress={actions.openRoster}
				style={{ bottom: insets.bottom + 120 }}
			>
				<Icon color={ink} name="square.and.pencil" size={22} />
			</GlassButton>
		</Flat>
	);
}

function Footer({ empty, q }: { empty: boolean; q: string }) {
	const { filter } = useProtoConnect();
	if (q.trim()) {
		return empty ? (
			<AppText center className="py-14" color="muted" variant="callout">
				No chats match “{q.trim()}”
			</AppText>
		) : null;
	}
	if (filter === "all") {
		return empty ? (
			<EmptyNote
				body="Tap the pencil to find a Xolacer. Your chats with them live here."
				title="No chats yet"
			/>
		) : null;
	}
	return (
		<View className="items-center gap-3 py-10">
			{empty ? (
				<AppText color="muted" variant="callout">
					{filter === "unread" ? "No unread chats" : "No requests right now"}
				</AppText>
			) : null}
			<PressScale onPress={() => actions.setFilter("all")}>
				<AppText color="accentInk" variant="callout" weight="semibold">
					Show all chats
				</AppText>
			</PressScale>
		</View>
	);
}
