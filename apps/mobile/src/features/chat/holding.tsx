import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "./copy";

const MARK = { android: "local_fire_department", ios: "flame.fill" } as const;

/** All of Connect while Chat v1 waits for its switch (plan §8.6). */
export function Holding({ onHelp }: { onHelp: () => void }) {
	const onAccent = useTokenColor("accent-foreground");
	return (
		<View className="flex-1 items-center justify-center gap-4 bg-background px-10">
			<View className="size-12 items-center justify-center rounded-full bg-accent">
				<Icon color={onAccent} name={MARK} size={26} />
			</View>
			<AppText accessibilityRole="header" center variant="headline">
				{COPY.holding.title}
			</AppText>
			<AppText center color="muted" variant="callout">
				{COPY.holding.body}
			</AppText>
			<PressScale
				accessibilityRole="button"
				className="mt-4 rounded-full bg-danger-wash px-4 py-2.5"
				onPress={onHelp}
			>
				<AppText color="dangerInk" variant="callout" weight="semibold">
					{COPY.holding.help}
				</AppText>
			</PressScale>
		</View>
	);
}
