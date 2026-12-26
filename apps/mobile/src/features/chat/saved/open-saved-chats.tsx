import { useRouter } from "expo-router";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { playSoftPress } from "@/lib/haptics";
import { COPY } from "../copy";
import { useSavedPlace } from "./place";
import { useSavedChats } from "./use-saved-chats";

/** On the message that Xolace can't be reached: the way to the chats this phone has, if any. */
export function OpenSavedChats() {
	const router = useRouter();
	const saved = useSavedChats();
	useSavedPlace(null);
	return saved ? (
		<PressScale
			accessibilityHint={COPY.saved.openHint}
			accessibilityRole="link"
			className="min-h-11 justify-center px-4"
			haptic={playSoftPress}
			onPress={() => router.push("/saved-chats")}
			testID="open-saved-chats"
		>
			<AppText color="accent" variant="callout" weight="semibold">
				{COPY.saved.open}
			</AppText>
		</PressScale>
	) : null;
}
