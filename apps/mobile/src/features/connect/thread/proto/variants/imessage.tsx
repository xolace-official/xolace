// PROTOTYPE (throwaway, #1271). Variant A, "iMessage": tailed bubbles grouped tight,
// tapback badges on the corner, status words only under your latest, times hidden
// until you drag the whole thread left.
import type { ComponentType } from "react";
import { Pressable, View } from "react-native";
import Animated, {
	LayoutAnimationConfig,
	ZoomIn,
	ZoomOut,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { PressTarget } from "../parts/press-target";
import { PrivateCard } from "../parts/private-card";
import { SwipeReply } from "../parts/swipe-reply";
import { useProto } from "../proto-context";
import {
	type MessageRow,
	type Row,
	statusText,
	timeLabel,
} from "../proto-model";

const POP = ZoomIn.springify()
	.dampingRatio(0.5)
	.delay(220)
	.reduceMotion(PLAY_AS_CHOSEN.reduceMotion);
const DROP = ZoomOut.duration(160).reduceMotion(PLAY_AS_CHOSEN.reduceMotion);

/** What sits under a bubble: A's status words, or D's receipt. */
type Footer = ComponentType<{ row: MessageRow }>;

function Tail({ mine, color }: { mine: boolean; color: string }) {
	return (
		<Svg
			height={17}
			style={{
				bottom: 0,
				position: "absolute",
				[mine ? "right" : "left"]: -5,
				transform: [{ scaleX: mine ? 1 : -1 }],
			}}
			viewBox="0 0 12 17"
			width={12}
		>
			<Path d="M0 0 V10 C0 14 3 17 12 17 C7 15 5 11 5 0 Z" fill={color} />
		</Svg>
	);
}

export function IMessageBubble({ row }: { row: MessageRow }) {
	const m = row.message;
	const accent = useTokenColor("accent");
	const surface = useTokenColor("surface-secondary");
	const muted = useTokenColor("muted");
	if (row.big) {
		return (
			<AppText className="text-[46px] leading-[54px]" variant="body">
				{m.text}
			</AppText>
		);
	}
	const gone = m.deleted || m.removed;
	const failed = m.status === "blocked" || m.status === "notSent";
	return (
		<View
			className={cn(
				"rounded-[19px] px-3.5 py-2",
				gone && "border border-separator bg-transparent",
				!gone && (m.mine ? "bg-accent" : "bg-surface-secondary"),
				(failed || m.status === "waiting") && "opacity-70"
			)}
			style={{ borderCurve: "continuous" }}
		>
			{gone ? (
				<View className="flex-row items-center gap-1.5">
					{m.removed ? (
						<Icon
							color={muted}
							name={{ android: "shield", ios: "shield" }}
							size={13}
						/>
					) : null}
					<AppText color="muted" italic variant="body">
						{m.removed ? "Removed by Xolace" : "This message was deleted"}
					</AppText>
				</View>
			) : (
				<AppText
					color={m.mine ? "accentForeground" : "foreground"}
					variant="body"
				>
					{m.text}
				</AppText>
			)}
			{row.last && !gone ? (
				<Tail color={m.mine ? accent : surface} mine={m.mine} />
			) : null}
		</View>
	);
}

export function IMessageStatus({ row }: { row: MessageRow }) {
	const m = row.message;
	const danger = m.status === "blocked" || m.status === "notSent";
	const { thread } = useProto();
	if (!(row.showStatus && m.status)) {
		return m.edited ? (
			<AppText
				className="mt-0.5 mr-1 self-end text-[11px]"
				color="muted"
				variant="caption"
			>
				Edited
			</AppText>
		) : null;
	}
	const label = statusText(m);
	return (
		<View className="mt-0.5 mr-1 items-end">
			<AppText
				className="text-[11px]"
				color={danger ? "dangerInk" : "muted"}
				variant="caption"
				weight={danger ? "semibold" : "regular"}
			>
				{label}
			</AppText>
			{m.reason ? (
				<AppText className="text-[11px]" color="muted" variant="caption">
					{m.reason}
				</AppText>
			) : null}
			{m.status === "blocked" ? (
				<Pressable hitSlop={8} onPress={() => thread.actions.editBlocked(m)}>
					<AppText
						className="text-[12px]"
						color="accent"
						variant="caption"
						weight="semibold"
					>
						Edit
					</AppText>
				</Pressable>
			) : null}
		</View>
	);
}

function Reactions({ row }: { row: MessageRow }) {
	const r = row.message.reactions ?? [];
	const { reduced } = useProto();
	// After Bluesky (MessageItem.tsx): badges already there when the row mounts stay put;
	// one added later pops in on a spring once the menu has gone, and one taken back
	// shrinks away. Keyed by row so a recycled cell counts as a fresh mount.
	return (
		<LayoutAnimationConfig key={row.id} skipEntering>
			{r.length > 0 ? (
				<View
					className={cn(
						"absolute -top-3.5 flex-row",
						row.message.mine ? "-left-3" : "-right-3"
					)}
				>
					{r.map((x) => (
						<Animated.View
							className={cn(
								"-ml-1.5 h-7 w-7 items-center justify-center rounded-full border-2 border-background",
								x.mine ? "bg-accent" : "bg-surface-secondary"
							)}
							entering={reduced ? undefined : POP}
							exiting={reduced ? undefined : DROP}
							key={x.emoji + x.mine}
						>
							<AppText className="text-[13px]" variant="caption">
								{x.emoji}
							</AppText>
						</Animated.View>
					))}
				</View>
			) : null}
		</LayoutAnimationConfig>
	);
}

function MessageRowView({ row, Foot }: { row: MessageRow; Foot: Footer }) {
	const m = row.message;
	const { thread, jumpTo } = useProto();
	const failed = m.status === "blocked" || m.status === "notSent";
	const danger = useTokenColor("danger-ink");
	return (
		<SwipeReply
			enabled={!(m.deleted || m.removed || failed)}
			mine={m.mine}
			onReply={() => thread.actions.setReplyTo(m)}
			time={
				<AppText className="text-[11px]" color="muted" variant="caption">
					{timeLabel(m.at)}
				</AppText>
			}
		>
			<View
				className={cn(
					"px-4",
					row.first ? "mt-2" : "mt-[3px]",
					m.mine ? "items-end" : "items-start",
					m.reactions?.length && "mt-4"
				)}
			>
				{row.quote ? (
					<Pressable
						className="mb-1 max-w-[70%] flex-row items-center gap-1.5 opacity-70"
						onPress={() => jumpTo(row.quote?.id ?? "")}
					>
						<View className="h-full w-0.5 rounded-full bg-separator" />
						<AppText
							className="text-[13px]"
							color="muted"
							numberOfLines={2}
							variant="caption"
						>
							{row.quote.deleted
								? "Original message was deleted"
								: row.quote.text}
						</AppText>
					</Pressable>
				) : null}
				<View className="max-w-[78%] flex-row items-center gap-2">
					{failed && m.mine ? (
						<Icon
							color={danger}
							name={{ android: "error", ios: "exclamationmark.circle.fill" }}
							size={20}
						/>
					) : null}
					<PressTarget className="shrink" message={m}>
						<IMessageBubble row={row} />
						<Reactions row={row} />
					</PressTarget>
				</View>
				<Foot row={row} />
			</View>
		</SwipeReply>
	);
}

export function IMessageRow({
	row,
	Foot = IMessageStatus,
}: {
	row: Row;
	Foot?: Footer;
}) {
	if (row.kind === "message") {
		return <MessageRowView Foot={Foot} row={row} />;
	}
	if (row.kind === "card") {
		return <PrivateCard kind={row.item.card} look="imessage" />;
	}
	return (
		<AppText
			className="mt-4 mb-1 text-center text-[11px]"
			color="muted"
			variant="caption"
			weight={row.kind === "divider" ? "semibold" : "regular"}
		>
			{row.kind === "divider" ? row.label : row.item.text}
		</AppText>
	);
}
