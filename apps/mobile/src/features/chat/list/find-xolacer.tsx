import { View } from "react-native";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { ASKING } from "../asking/copy";
import { useFloatInset } from "./use-float-inset";

const PENCIL = { android: "edit_square", ios: "square.and.pencil" } as const;
const GAP = 14;
const SIZE = 56;

/** What the last chat needs under it to clear the button. */
export const FIND_ROOM = SIZE + GAP;

/** A new chat starts with finding someone to ask. */
export function FindXolacer({ onPress }: { onPress: () => void }) {
	const bottom = useFloatInset(true);
	const color = useTokenColor("accent-foreground");
	return (
		<View className="absolute right-gutter" style={{ bottom: bottom + GAP }}>
			<GlassButton
				accessibilityLabel={ASKING.find}
				className="items-center justify-center rounded-full"
				fill="accent"
				haptic={playSoftPress}
				onPress={onPress}
				style={{ height: SIZE, width: SIZE }}
				testID="find-xolacer"
			>
				<Icon color={color} name={PENCIL} size={22} />
			</GlassButton>
		</View>
	);
}
