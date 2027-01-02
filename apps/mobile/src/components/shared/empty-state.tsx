import { View } from "react-native";
import { EaseView, FADE_IN } from "@/design/ease";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { AppText } from "./app-text";
import { EmptyArt, type EmptyScene } from "./empty-art";
import { PressScale } from "./press-scale";

interface Props {
	action?: { label: string; onPress: () => void };
	/** The picture over the words; a screen for something gone or switched off has none. */
	art?: EmptyScene;
	body?: string;
	className?: string;
	title: string;
}

export function EmptyState({ title, body, art, action, className }: Props) {
	return (
		<EaseView {...FADE_IN} className={cn("items-center px-10", className)}>
			{art ? (
				<View className="mb-4">
					<EmptyArt scene={art} />
				</View>
			) : null}
			<AppText accessibilityRole="header" center variant="headline">
				{title}
			</AppText>
			{body ? (
				<AppText
					center
					className="mt-1.5 max-w-75 text-[15px] leading-[21px]"
					color="muted"
					variant="callout"
				>
					{body}
				</AppText>
			) : null}
			{action ? (
				<PressScale
					accessibilityRole="button"
					className="mt-4 h-10 justify-center rounded-[20px] bg-accent-wash px-4.5"
					haptic={playSoftPress}
					onPress={action.onPress}
				>
					<AppText color="accentInk" variant="callout" weight="semibold">
						{action.label}
					</AppText>
				</PressScale>
			) : null}
		</EaseView>
	);
}
