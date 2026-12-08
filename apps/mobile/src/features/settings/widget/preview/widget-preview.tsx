import { useWindowDimensions, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { Image } from "@/components/shared/styled";
import { useScheme } from "@/design/scheme";
import {
	WIDGET_SETUP_COPY as C,
	WIDGET_SETUP_ICONS as I,
} from "@/features/settings/widget/copy";
import { useTokenColor } from "@/lib/use-token-color";

/** The medium widget's shape (iOS: 338 × 158 pt on a 6.1" phone). */
const ASPECT = 158 / 338;
const MAX_W = 338;
const GUTTER = 32;
/** Room for the padded words and quick action on a narrow phone (320 pt). */
const MIN_H = 148;
const FLUX_SHARE = 0.78;

const FIELD = {
	dark: require("@/assets/images/widget/field-frost-dark.png"),
	light: require("@/assets/images/widget/field-frost-light.png"),
};
const FLUX = require("@/assets/images/widget/flux-stones.png");

/**
 * A picture of the frosted widget showing the showing-up fact, drawn from
 * the widget's own art (its colour field and Flux) with the app's ink. A
 * still: the real widget's headline changes with what's waiting.
 */
export function WidgetPreview() {
	const { width: screen } = useWindowDimensions();
	const scheme = useScheme();
	const foreground = useTokenColor("foreground");
	const width = Math.min(MAX_W, screen - GUTTER * 2);
	const height = Math.max(MIN_H, Math.round(width * ASPECT));
	return (
		<View
			accessibilityLabel={C.preview.a11y}
			accessibilityRole="image"
			accessible
			className="self-center overflow-hidden rounded-[24px] border-continuous shadow-card"
			style={{ minHeight: height, width }}
		>
			<Image
				className="absolute inset-0"
				contentFit="cover"
				source={FIELD[scheme]}
			/>
			<Image
				className="absolute right-2 bottom-1"
				contentFit="contain"
				source={FLUX}
				style={{ height: height * FLUX_SHARE, width: height * FLUX_SHARE }}
			/>
			<View className="flex-1 justify-between gap-3 p-4">
				<View className="gap-0.5">
					<View className="flex-row items-center gap-1.5">
						<Icon color={foreground} name={I.eyebrow} size={12} />
						<AppText
							className="text-[12px] leading-4"
							variant="caption"
							weight="medium"
						>
							{C.preview.eyebrow}
						</AppText>
					</View>
					<AppText
						className="text-[30px] leading-9"
						variant="title"
						weight="bold"
					>
						{C.preview.headline}
					</AppText>
					<AppText
						className="text-[13px] text-foreground/70 leading-[18px]"
						variant="footnote"
					>
						{C.preview.detail}
					</AppText>
				</View>
				<View className="flex-row self-start rounded-full border border-foreground/10 bg-background/55 px-3 py-1.5">
					<View className="flex-row items-center gap-1.5">
						<Icon color={foreground} name={I.action} size={13} />
						<AppText
							className="text-[13px] leading-4"
							variant="footnote"
							weight="semibold"
						>
							{C.preview.action}
						</AppText>
					</View>
				</View>
			</View>
		</View>
	);
}
