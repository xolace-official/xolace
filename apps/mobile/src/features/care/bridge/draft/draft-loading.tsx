import { useEffect } from "react";
import { Platform, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { FluxFace } from "@/components/shared/flux-face";
import { useBridgeScreen } from "@/features/care/bridge/bridge-data";
import { recipientOf } from "@/features/care/bridge/bridge-model";
import { COPY } from "@/features/care/bridge/copy";
import { ShimmerText } from "@/features/care/bridge/draft/shimmer-text";
import { announce } from "@/lib/announce";

const FLUX_SIZE = 132;

export function DraftLoading() {
	const { state } = useBridgeScreen();
	const title = COPY.loading.title(recipientOf(state.recipient.name));
	// The live region below is Android's; VoiceOver hears it as an announcement.
	// biome-ignore lint/plugin/no-unreasoned-effect: announces the loading title to VoiceOver (AccessibilityInfo).
	useEffect(() => {
		if (Platform.OS === "ios") {
			announce(title);
		}
	}, [title]);
	return (
		<View
			accessibilityLiveRegion="polite"
			className="flex-1 items-center justify-center gap-3 px-8"
		>
			<FluxFace
				face="thinking"
				height={FLUX_SIZE}
				label={COPY.loading.mascot}
				width={FLUX_SIZE}
			/>
			<ShimmerText text={title} />
			<AppText center color="muted" variant="callout">
				{COPY.loading.sub}
			</AppText>
		</View>
	);
}
