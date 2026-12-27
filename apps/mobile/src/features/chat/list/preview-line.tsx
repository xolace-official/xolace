import type { ComponentProps } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon, type IconName } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { REMOVED_ICON } from "../removed-icon";
import { Ticks } from "../ticks";
import type { Preview } from "./preview";

type Color = ComponentProps<typeof AppText>["color"];

interface Look {
	color?: Color;
	icon?: IconName;
	italic?: boolean;
}

const QUIET: Look = { italic: true };

/** What sets each kind apart, beside its words. Never by colour alone. */
const LOOK: Record<Preview["kind"], Look> = {
	deleted: { ...QUIET, icon: REMOVED_ICON.deleted },
	draft: { icon: { android: "edit", ios: "pencil" } },
	event: QUIET,
	hidden: { ...QUIET, icon: REMOVED_ICON.hidden },
	message: {},
	notSent: {
		color: "dangerInk",
		icon: { android: "error", ios: "exclamationmark.circle" },
	},
	typing: { color: "accentInk" },
	waiting: { icon: { android: "schedule", ios: "clock" } },
};

const ICON = 13;

export function KindIcon({ kind }: Pick<Preview, "kind">) {
	const { icon } = LOOK[kind];
	const color = useTokenColor(kind === "notSent" ? "danger-ink" : "muted");
	return icon ? <Icon color={color} name={icon} size={ICON} /> : null;
}

/** `bold` while it is news to them. */
export function PreviewLine({
	bold,
	preview: { kind, receipt, text },
}: {
	bold: boolean;
	preview: Preview;
}) {
	const { color, italic } = LOOK[kind];
	const plain = bold ? "foreground" : "muted";
	return (
		<View className="min-w-0 flex-1 flex-row items-center gap-1.5">
			<KindIcon kind={kind} />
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
