import { useWindowDimensions } from "react-native";
import { Icon, type IconName } from "@/components/shared/icon";
import { BODY_MAX_SCALE } from "@/design/type";
import { useTokenColor } from "@/lib/use-token-color";
import type { ServerItem } from "./item-text";

type Removed = NonNullable<ServerItem["removed"]>;

export const REMOVED_ICON: Record<Removed, IconName> = {
	deleted: { android: "block", ios: "nosign" },
	hidden: { android: "visibility_off", ios: "eye.slash" },
};

/** Before the words that stand in for a message that was taken back. It grows with them. */
export function RemovedIcon({ kind, size }: { kind: Removed; size: number }) {
	const muted = useTokenColor("muted");
	const { fontScale } = useWindowDimensions();
	return (
		<Icon
			color={muted}
			name={REMOVED_ICON[kind]}
			size={size * Math.min(fontScale, BODY_MAX_SCALE)}
		/>
	);
}
