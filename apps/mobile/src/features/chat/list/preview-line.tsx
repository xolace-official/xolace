import type { ComponentProps } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { Ticks } from "../ticks";
import type { Preview } from "./list-model";

type Color = ComponentProps<typeof AppText>["color"];

interface Look {
	color?: Color;
	icon?: IconName;
	italic?: boolean;
}

const QUIET: Look = { italic: true };

/** What sets each kind apart, beside its words. Never by colour alone. */
const LOOK: Record<Preview["kind"], Look> = {
	deleted: { ...QUIET, icon: { android: "block", ios: "nosign" } },
	draft: { icon: { android: "edit", ios: "pencil" } },
	event: QUIET,
	hidden: { ...QUIET, icon: { android: "visibility_off", ios: "eye.slash" } },
	message: {},
	notSent: {
		color: "dangerInk",
		icon: { android: "error", ios: "exclamationmark.circle" },
	},
	typing: { color: "accentInk" },
	waiting: { icon: { android: "schedule", ios: "clock" } },
};

const ICON = 13;

/** `bold` while it is news to them. */
export function PreviewLine({
	bold,
	preview: { kind, receipt, text },
}: {
	bold: boolean;
	preview: Preview;
}) {
	const { color, icon, italic } = LOOK[kind];
	const muted = useTokenColor("muted");
	const danger = useTokenColor("danger-ink");
	const plain = bold ? "foreground" : "muted";
	return (
		<View className="min-w-0 flex-1 flex-row items-center gap-1.5">
			{icon ? (
				<Icon
					color={kind === "notSent" ? danger : muted}
					name={icon}
					size={ICON}
				/>
			) : null}
			<AppText
				className="flex-1"
				color={color ?? plain}
				italic={italic}
				numberOfLines={1}
				variant="detail"
				weight={bold || kind === "typing" ? "medium" : undefined}
			>
				{text}
			</AppText>
			{receipt ? <Ticks receipt={receipt} /> : null}
		</View>
	);
}
