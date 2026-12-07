import { useRouter } from "expo-router";
import { Pressable } from "react-native";
import Animated, { type SharedValue } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { SEAT } from "../copy";
import { ink } from "../first-run-palette";
import type { SEng } from "../story/story-scene";
import { useSeatFootStyle } from "./seat-terms";

const LINK_SLOP = { bottom: 10, left: 12, right: 12, top: 10 };
const LINK_INK = 0.6;

/**
 * "Have a gift code?" (#1027): someone who installed from a gift page types
 * its code here; it waits on the device until sign-in and signup finish.
 * Fades in with the terms line under it.
 */
export function SeatGiftLink({
	eng,
	disabled,
}: {
	eng: SharedValue<SEng>;
	disabled: boolean;
}) {
	const router = useRouter();
	const style = useSeatFootStyle(eng);
	return (
		<Animated.View className="items-center" style={style}>
			<Pressable
				accessibilityRole="link"
				accessibilityState={{ disabled }}
				disabled={disabled}
				hitSlop={LINK_SLOP}
				onPress={() => router.push("/gift-code")}
			>
				<AppText
					className="underline"
					style={{ color: ink(LINK_INK) }}
					variant="footnote"
				>
					{SEAT.giftCode}
				</AppText>
			</Pressable>
		</Animated.View>
	);
}
