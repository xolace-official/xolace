// PROTOTYPE (throwaway, #1271). Variant D, the blend picked after the A/B round: A's
// header, bubbles, tapbacks, long-press menu and time drag; B's composer and send rise
// (see chromeOf / composerOf). Its own part is the receipt: soft hand-drawn checks under
// your latest message, one muted when sent, two in the accent once read, in place of
// A's "Read 6:46 AM" words. Failures keep A's words, since they need reading.
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { type MessageRow, type Row, timeLabel } from "../proto-model";
import { IMessageBubble, IMessageRow, IMessageStatus } from "./imessage";

/** Rounded strokes, so it reads as a check without being WhatsApp's glyph. */
const TICK = "M1.5 6.8 L4.6 9.8 L10.5 2.6";

function Checks({ read, color }: { read: boolean; color: string }) {
	return (
		<Svg
			height={12}
			viewBox={`0 0 ${read ? 17 : 12} 12`}
			width={read ? 17 : 12}
		>
			<Path
				d={TICK}
				fill="none"
				stroke={color}
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth={1.7}
			/>
			{read ? (
				<Path
					d={TICK}
					fill="none"
					stroke={color}
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth={1.7}
					transform="translate(5 0)"
				/>
			) : null}
		</Svg>
	);
}

function Receipt({ row }: { row: MessageRow }) {
	const m = row.message;
	const accent = useTokenColor("accent");
	const muted = useTokenColor("muted");
	const failed = m.status === "blocked" || m.status === "notSent";
	if (!(row.showStatus && m.status) || failed) {
		return <IMessageStatus row={row} />;
	}
	const pending = m.status === "waiting" || m.status === "sending";
	return (
		<View className="mt-1 mr-1 flex-row items-center gap-1 self-end">
			<AppText className="text-[11px]" color="muted" variant="caption">
				{m.edited ? `Edited · ${timeLabel(m.at)}` : timeLabel(m.at)}
			</AppText>
			{pending ? (
				<Icon
					color={muted}
					name={{ android: "schedule", ios: "clock" }}
					size={11}
				/>
			) : (
				<Checks
					color={m.status === "read" ? accent : muted}
					read={m.status === "read"}
				/>
			)}
		</View>
	);
}

export const BlendBubble = IMessageBubble;

export function BlendRow({ row }: { row: Row }) {
	return <IMessageRow Foot={Receipt} row={row} />;
}
