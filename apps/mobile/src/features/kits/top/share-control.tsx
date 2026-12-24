import { ActivityIndicator } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { useKitPageScreen, useReadyKit } from "../kit-page-data";
import { KIT_SHARE } from "../share/copy";

const SHARE = { android: "share", ios: "square.and.arrow.up" } as const;

/** Share, beside Add: the kit's link, in the phone's own share sheet (#1240). */
export function ShareControl() {
	const { share } = useKitPageScreen();
	const { canShare } = useReadyKit();
	const ink = useTokenColor("accent-ink");
	if (!canShare) {
		return null;
	}
	return (
		<PressScale
			accessibilityLabel={share.busy ? KIT_SHARE.getting : KIT_SHARE.share}
			accessibilityRole="button"
			accessibilityState={{ busy: share.busy, disabled: share.busy }}
			className="h-12 flex-row items-center gap-1.5 rounded-full border border-border bg-surface px-5"
			disabled={share.busy}
			onPress={share.send}
			testID="kit-share"
		>
			{share.busy ? (
				<ActivityIndicator color={ink} size="small" />
			) : (
				<Icon color={ink} name={SHARE} size={14} />
			)}
			<AppText color="accentInk" variant="callout" weight="semibold">
				{KIT_SHARE.share}
			</AppText>
		</PressScale>
	);
}
