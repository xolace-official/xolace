// PROTOTYPE (throwaway, #1271). Variant B, "Signal": squared-off joins inside a group,
// the quote embedded in the bubble, time and ticks inside every bubble, a reaction pill
// hanging below, day dividers as floating chips.
import { Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { PressTarget } from "../parts/press-target";
import { PrivateCard } from "../parts/private-card";
import { SwipeReply } from "../parts/swipe-reply";
import { useProto } from "../proto-context";
import {
	type MessageRow,
	type Row,
	type Status,
	timeLabel,
} from "../proto-model";

const TICK: Record<Status, IconName> = {
	blocked: { android: "block", ios: "nosign" },
	notSent: { android: "error", ios: "exclamationmark.circle" },
	read: { android: "done_all", ios: "checkmark.circle.fill" },
	sending: { android: "schedule", ios: "circle.dotted" },
	sent: { android: "check", ios: "checkmark.circle" },
	waiting: { android: "schedule", ios: "clock" },
};

function corners(row: MessageRow) {
	const { mine } = row.message;
	return cn(
		"rounded-[18px]",
		!row.first && (mine ? "rounded-tr-[5px]" : "rounded-tl-[5px]"),
		!row.last && (mine ? "rounded-br-[5px]" : "rounded-bl-[5px]")
	);
}

export function SignalBubble({ row }: { row: MessageRow }) {
	const m = row.message;
	const { jumpTo } = useProto();
	const onAccent = useTokenColor(m.mine ? "accent-foreground" : "muted");
	const gone = m.deleted || m.removed;
	if (row.big) {
		return (
			<AppText className="text-[46px] leading-[54px]" variant="body">
				{m.text}
			</AppText>
		);
	}
	return (
		<View
			className={cn(
				corners(row),
				"px-3 pt-2 pb-1.5",
				gone
					? "border border-separator"
					: m.mine
						? "bg-accent"
						: "bg-surface-secondary",
				m.status === "waiting" && "opacity-70"
			)}
			style={{ borderCurve: "continuous" }}
		>
			{row.quote ? (
				<Pressable
					className="mb-1.5 flex-row overflow-hidden rounded-[10px] bg-background/25"
					onPress={() => jumpTo(row.quote?.id ?? "")}
				>
					<View className="w-1 bg-accent-ink" />
					<View className="flex-1 px-2 py-1.5">
						<AppText
							className="text-[12px]"
							color={m.mine ? "accentForeground" : "accentInk"}
							variant="caption"
							weight="semibold"
						>
							{row.quote.mine ? "You" : "Amara"}
						</AppText>
						<AppText
							className="text-[13px]"
							color={m.mine ? "accentForeground" : "muted"}
							numberOfLines={2}
							variant="caption"
						>
							{row.quote.text || "Original message was deleted"}
						</AppText>
					</View>
				</Pressable>
			) : null}
			<AppText
				color={gone ? "muted" : m.mine ? "accentForeground" : "foreground"}
				italic={Boolean(gone)}
				variant="body"
			>
				{m.removed
					? "Removed by Xolace"
					: m.deleted
						? "This message was deleted"
						: m.text}
			</AppText>
			<View className="mt-0.5 flex-row items-center justify-end gap-1 self-end">
				{m.edited ? (
					<AppText
						className="text-[11px] opacity-80"
						color={m.mine ? "accentForeground" : "muted"}
						variant="caption"
					>
						edited
					</AppText>
				) : null}
				<AppText
					className="text-[11px] opacity-80"
					color={m.mine ? "accentForeground" : "muted"}
					variant="caption"
				>
					{timeLabel(m.at)}
				</AppText>
				{m.mine && m.status && !gone ? (
					<Icon color={onAccent} name={TICK[m.status]} size={12} />
				) : null}
			</View>
		</View>
	);
}

function MessageRowView({ row }: { row: MessageRow }) {
	const m = row.message;
	const { thread } = useProto();
	const failed = m.status === "blocked" || m.status === "notSent";
	return (
		<SwipeReply
			enabled={!(m.deleted || m.removed || failed)}
			mine={m.mine}
			onReply={() => thread.actions.setReplyTo(m)}
		>
			<View
				className={cn(
					"px-3",
					row.first ? "mt-2.5" : "mt-0.5",
					m.mine ? "items-end" : "items-start"
				)}
			>
				<View className="max-w-[80%]">
					<PressTarget message={m}>
						<SignalBubble row={row} />
					</PressTarget>
					{m.reactions?.length ? (
						<View
							className={cn(
								"-mt-1.5 flex-row gap-0.5 self-start rounded-full border-2 border-background bg-surface px-1.5 py-0.5",
								m.mine ? "mr-2 self-end" : "ml-2"
							)}
						>
							{m.reactions.map((r) => (
								<AppText
									className="text-[12px]"
									key={r.emoji + r.mine}
									variant="caption"
								>
									{r.emoji}
								</AppText>
							))}
							{m.reactions.length > 1 ? (
								<AppText
									className="text-[11px]"
									color="muted"
									variant="caption"
								>
									{m.reactions.length}
								</AppText>
							) : null}
						</View>
					) : null}
				</View>
				{failed ? (
					<Pressable
						className="mt-1 mr-1 items-end"
						disabled={m.status !== "blocked"}
						onPress={() => thread.actions.editBlocked(m)}
					>
						<AppText
							className="text-[12px]"
							color="dangerInk"
							variant="caption"
							weight="semibold"
						>
							{m.status === "blocked"
								? "This message wasn't sent · Edit"
								: "Not sent · tap for options"}
						</AppText>
						{m.reason ? (
							<AppText className="text-[11px]" color="muted" variant="caption">
								{m.reason}
							</AppText>
						) : null}
					</Pressable>
				) : null}
			</View>
		</SwipeReply>
	);
}

export function SignalRow({ row }: { row: Row }) {
	if (row.kind === "message") {
		return <MessageRowView row={row} />;
	}
	if (row.kind === "card") {
		return <PrivateCard kind={row.item.card} look="signal" />;
	}
	if (row.kind === "divider") {
		return (
			<View className="my-3 self-center rounded-full bg-surface px-3 py-1">
				<AppText
					className="text-[12px]"
					color="muted"
					variant="caption"
					weight="semibold"
				>
					{row.label}
				</AppText>
			</View>
		);
	}
	return (
		<AppText
			className="mx-10 my-2 text-center text-[12px]"
			color="muted"
			variant="caption"
		>
			{row.item.text}
		</AppText>
	);
}
