import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";

const ARCHIVE = { android: "archive", ios: "archivebox" } as const;

/** The way into Archived, at the top of Chats: it is always in reach, never under the tab bar. */
export function ArchivedRow({
	count,
	onPress,
}: {
	count: number;
	onPress: () => void;
}) {
	const muted = useTokenColor("muted");
	return (
		<PressScale
			accessibilityLabel={COPY.archivedRow.a11y(count)}
			className="flex-row items-center gap-2.5 px-1 py-3"
			haptic={playSoftPress}
			onPress={onPress}
		>
			<Icon color={muted} name={ARCHIVE} size={16} />
			<AppText className="text-[15.5px]" color="muted" variant="callout">
				{COPY.archivedRow.label(count)}
			</AppText>
		</PressScale>
	);
}
