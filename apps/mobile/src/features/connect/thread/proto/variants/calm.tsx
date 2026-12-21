// PROTOTYPE (throwaway, #1271). Variant C, "Xolace calm": the other person's words sit
// on the page like a letter, under their name and time; only yours are in soft pills.
// Days are headings, reactions read as words, motion is a slow fade.
import { Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import { PressTarget } from "../parts/press-target";
import { PrivateCard } from "../parts/private-card";
import { SwipeReply } from "../parts/swipe-reply";
import { useProto } from "../proto-context";
import { COUNTERPART } from "../proto-fixtures";
import {
	type MessageRow,
	type Row,
	statusText,
	timeLabel,
} from "../proto-model";

export function CalmBubble({ row }: { row: MessageRow }) {
	const m = row.message;
	const gone = m.deleted || m.removed;
	const words = m.removed ? "Removed by Xolace" : "This message was deleted";
	if (!m.mine) {
		return (
			<AppText
				className={cn(
					"text-[17px] leading-[26px]",
					row.big && "text-[40px] leading-[48px]"
				)}
				color={gone ? "muted" : "foreground"}
				italic={Boolean(gone)}
				variant="reader"
			>
				{gone ? words : m.text}
			</AppText>
		);
	}
	return (
		<View
			className={cn(
				"rounded-[20px] px-4 py-2.5",
				row.big ? "bg-transparent" : "bg-accent-wash",
				(m.status === "waiting" ||
					m.status === "notSent" ||
					m.status === "blocked") &&
					"opacity-60"
			)}
			style={{ borderCurve: "continuous" }}
		>
			<AppText
				className={cn(row.big && "text-[40px] leading-[48px]")}
				color={gone ? "muted" : "foreground"}
				italic={Boolean(gone)}
				variant="body"
			>
				{gone ? words : m.text}
			</AppText>
		</View>
	);
}

function MessageRowView({ row }: { row: MessageRow }) {
	const m = row.message;
	const { thread, jumpTo } = useProto();
	const failed = m.status === "blocked" || m.status === "notSent";
	const status = row.showStatus ? statusText(m) : m.edited ? "Edited" : "";
	return (
		<SwipeReply
			enabled={!(m.deleted || m.removed || failed)}
			mine={m.mine}
			onReply={() => thread.actions.setReplyTo(m)}
		>
			<View
				className={cn(
					"px-6",
					row.first ? "mt-5" : "mt-1.5",
					m.mine ? "items-end" : "items-start"
				)}
			>
				{row.first && !m.mine ? (
					<AppText className="mb-1 text-[12px]" color="muted" variant="caption">
						{COUNTERPART.name} · {timeLabel(m.at)}
					</AppText>
				) : null}
				{row.quote ? (
					<Pressable
						className="mb-1.5 max-w-[80%] border-separator border-l-2 pl-2.5"
						onPress={() => jumpTo(row.quote?.id ?? "")}
					>
						<AppText
							className="text-[13px]"
							color="muted"
							italic
							numberOfLines={2}
							variant="caption"
						>
							“{row.quote.text || "Original message was deleted"}”
						</AppText>
					</Pressable>
				) : null}
				<View className={cn(m.mine ? "max-w-[80%]" : "max-w-[92%]")}>
					<PressTarget message={m}>
						<CalmBubble row={row} />
					</PressTarget>
				</View>
				{m.reactions?.length ? (
					<AppText className="mt-1 text-[12px]" color="muted" variant="caption">
						{m.reactions
							.map((r) => `${r.emoji} ${r.mine ? "you" : COUNTERPART.name}`)
							.join("   ")}
					</AppText>
				) : null}
				{status ? (
					<AppText
						className="mt-1 text-[12px]"
						color={failed ? "dangerInk" : "subtle"}
						variant="caption"
					>
						{status}
						{m.reason ? `. ${m.reason}` : ""}
					</AppText>
				) : null}
				{m.status === "blocked" ? (
					<Pressable hitSlop={8} onPress={() => thread.actions.editBlocked(m)}>
						<AppText
							className="text-[13px]"
							color="accent"
							variant="caption"
							weight="semibold"
						>
							Edit and resend
						</AppText>
					</Pressable>
				) : null}
			</View>
		</SwipeReply>
	);
}

export function CalmRow({ row }: { row: Row }) {
	if (row.kind === "message") {
		return <MessageRowView row={row} />;
	}
	if (row.kind === "card") {
		return <PrivateCard kind={row.item.card} look="calm" />;
	}
	if (row.kind === "divider") {
		return (
			<AppText className="mx-6 mt-9 mb-1" variant="headline" weight="semibold">
				{row.label}
			</AppText>
		);
	}
	return (
		<View className="mx-6 my-4 flex-row items-center gap-3">
			<View className="h-px flex-1 bg-separator" />
			<AppText className="text-[12px]" color="subtle" variant="caption">
				{row.item.text}
			</AppText>
			<View className="h-px flex-1 bg-separator" />
		</View>
	);
}
