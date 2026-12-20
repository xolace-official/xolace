import { Alert, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { SUPPORT_KIT } from "@/components/support-kit/copy";
import {
	type KitMaker,
	makerLine,
	vouchedMark,
} from "@/components/support-kit/support-kit-model";
import { useTokenColor } from "@/lib/use-token-color";

/** Tapping the vouched mark says what it promises: who made it, not that it works. */
const explainVouched = () =>
	Alert.alert(SUPPORT_KIT.vouchedTitle, SUPPORT_KIT.vouchedWhy);

/** Who made a kit, with the vouched mark for Xolacers and partners. */
export function MakerLine({
	maker,
	variant = "footnote",
	center = false,
}: {
	center?: boolean;
	maker: KitMaker;
	variant?: "footnote" | "callout";
}) {
	const ink = useTokenColor("accent-ink");
	const line = makerLine(maker);
	const mark = vouchedMark(maker);
	if (!line) {
		return null;
	}
	return (
		<View
			className={
				center
					? "flex-row flex-wrap items-center justify-center gap-1"
					: "flex-row flex-wrap items-center gap-1"
			}
		>
			<AppText color="muted" numberOfLines={1} variant={variant}>
				{line}
			</AppText>
			{mark ? (
				<PressScale
					className="flex-row items-center gap-0.5"
					onPress={explainVouched}
				>
					<Icon
						color={ink}
						name={{ android: "verified", ios: "checkmark.seal.fill" }}
						size={variant === "callout" ? 14 : 12}
					/>
					<AppText color="accentInk" variant={variant}>
						{mark}
					</AppText>
				</PressScale>
			) : null}
		</View>
	);
}
