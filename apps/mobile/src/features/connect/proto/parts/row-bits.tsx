// PROTOTYPE (throwaway, #1275). Bits every variant's row draws: the avatar (a photo for a
// Xolacer, a tag circle for a camper tag), the preview line and the small status glyphs.

import type { ComponentProps } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../parts/xolacer-avatar";
import { type ProtoChat, previewOf } from "../proto-model";

export function ProtoAvatar({
	chat,
	size = 52,
	dim,
}: {
	chat: ProtoChat;
	size?: number;
	dim?: boolean;
}) {
	if (chat.role === "xolacer" && !chat.photo) {
		// A camper tag: the last two digits on a quiet circle, never a face.
		return (
			<View
				className={cn(
					"items-center justify-center rounded-full bg-surface-secondary",
					dim && "opacity-50"
				)}
				style={{ height: size, width: size }}
			>
				<AppText color="muted" variant="callout" weight="semibold">
					{chat.name.slice(-2)}
				</AppText>
			</View>
		);
	}
	return (
		<XolacerAvatar
			id={chat.id}
			muted={dim}
			name={chat.name}
			online={chat.present}
			photoUrl={chat.photo}
			size={size}
		/>
	);
}

export function PreviewLine({
	chat,
	you,
	lines = 2,
	bold,
}: {
	chat: ProtoChat;
	you: boolean;
	lines?: number;
	bold?: boolean;
}) {
	const p = previewOf(chat, { you });
	const muted = useTokenColor("muted");
	const danger = useTokenColor("danger-ink");
	const accent = useTokenColor("accent-ink");
	if (chat.typing) {
		return (
			<AppText color="accentInk" variant="detail" weight="medium">
				typing…
			</AppText>
		);
	}
	return (
		<View className="flex-row items-start gap-1">
			{p.icon ? (
				<View className="pt-[2px]">
					<Icon
						color={p.warn ? danger : chat.draft ? accent : muted}
						name={p.icon as IconName}
						size={12}
					/>
				</View>
			) : null}
			<AppText
				className="shrink"
				color={p.warn ? "dangerInk" : bold ? "foreground" : "muted"}
				italic={p.quiet}
				numberOfLines={lines}
				variant="detail"
				weight={bold ? "medium" : undefined}
			>
				{p.text}
			</AppText>
		</View>
	);
}

/** Read ticks on my own last message: one muted, two accent once read (thread verdict). */
export function Ticks({ chat }: { chat: ProtoChat }) {
	const muted = useTokenColor("muted");
	const accent = useTokenColor("accent");
	if (
		chat.last.kind !== "text" ||
		!chat.last.mine ||
		chat.draft ||
		chat.typing
	) {
		return null;
	}
	return (
		<Icon
			color={chat.last.read ? accent : muted}
			name={chat.last.read ? "checkmark.circle.fill" : "checkmark"}
			size={12}
		/>
	);
}

export function MutedGlyph() {
	const muted = useTokenColor("muted");
	return <Icon color={muted} name="bell.slash.fill" size={12} />;
}

type IconName = ComponentProps<typeof Icon>["name"];
