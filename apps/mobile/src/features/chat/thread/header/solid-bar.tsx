import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { goBack } from "@/components/shared/back-button";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import { SolidPill } from "../solid-pill";
import { useThreadScreen } from "../thread-data";

const BACK = { android: "arrow_back", ios: "chevron.left" } as const;
const HELP = { android: "support", ios: "lifepreserver" } as const;

export function SolidBar() {
	const { actions } = useThreadScreen();
	const foreground = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	return (
		<View className="flex-row items-center justify-between px-gutter">
			<Circle
				color={foreground}
				icon={BACK}
				label={COPY.header.back}
				onPress={goBack}
			/>
			<Circle
				color={danger}
				icon={HELP}
				label={COPY.help}
				onPress={actions.openHelp}
			/>
		</View>
	);
}

function Circle({
	color,
	icon,
	label,
	onPress,
}: {
	color: string;
	icon: IconName;
	label: string;
	onPress: () => void;
}) {
	return (
		<PressScale accessibilityLabel={label} hitSlop={6} onPress={onPress}>
			<SolidPill className="size-11 items-center justify-center">
				<Icon color={color} name={icon} size={20} />
			</SolidPill>
		</PressScale>
	);
}

export function SolidName({ name }: { name: string }) {
	return (
		<SolidPill className="h-7 justify-center px-3">
			<AppText numberOfLines={1} variant="footnote" weight="semibold">
				{name}
			</AppText>
		</SolidPill>
	);
}
