// PROTOTYPE (throwaway, #1271). Report a message (ADR 0017): one reason, an unticked
// "Also block", send. Offline never gets here (Report needs a connection).
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated, {
	FadeIn,
	FadeOut,
	SlideInDown,
	SlideOutDown,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { COUNTERPART } from "../proto-fixtures";
import type { ProtoMessage } from "../proto-model";

const REASONS = [
	"Harassment or hate",
	"Sexual content",
	"Self-harm or suicide",
	"Asking for contact details",
	"Spam or scam",
	"Something else",
];

export function ReportSheet({
	m,
	onClose,
}: {
	m: ProtoMessage;
	onClose: () => void;
}) {
	const insets = useSafeAreaInsets();
	const [reason, setReason] = useState<string | null>(null);
	const [block, setBlock] = useState(false);
	const onAccent = useTokenColor("accent-foreground");
	return (
		<View className="absolute inset-0">
			<Animated.View
				className="absolute inset-0 bg-foreground/30"
				entering={FadeIn}
				exiting={FadeOut}
			>
				<Pressable className="flex-1" onPress={onClose} />
			</Animated.View>
			<Animated.View
				className="absolute right-0 bottom-0 left-0 gap-1 rounded-t-[28px] bg-surface px-5 pt-5"
				entering={SlideInDown.springify().dampingRatio(0.9)}
				exiting={SlideOutDown.duration(200)}
				style={{ paddingBottom: insets.bottom + 12 }}
			>
				<AppText variant="headline" weight="semibold">
					Report this message
				</AppText>
				<AppText
					className="mb-2"
					color="muted"
					numberOfLines={2}
					variant="callout"
				>
					“{m.text}”
				</AppText>
				{REASONS.map((r) => (
					<Pressable
						className="flex-row items-center justify-between py-2.5"
						key={r}
						onPress={() => setReason(r)}
					>
						<AppText variant="body">{r}</AppText>
						<View
							className={cn(
								"h-5 w-5 rounded-full border-2",
								reason === r ? "border-accent bg-accent" : "border-separator"
							)}
						/>
					</Pressable>
				))}
				<Pressable
					className="mt-2 flex-row items-center gap-3 border-separator border-t py-3"
					onPress={() => setBlock((b) => !b)}
				>
					<View
						className={cn(
							"h-5 w-5 items-center justify-center rounded-[6px] border-2",
							block ? "border-accent bg-accent" : "border-separator"
						)}
					>
						{block ? (
							<Icon
								color={onAccent}
								name={{ android: "check", ios: "checkmark" }}
								size={12}
							/>
						) : null}
					</View>
					<AppText variant="body">Also block {COUNTERPART.name}</AppText>
				</Pressable>
				<GlassButton
					className={cn(
						"mt-2 h-12 items-center justify-center",
						!reason && "opacity-40"
					)}
					disabled={!reason}
					fill="accent"
					onPress={onClose}
				>
					<AppText color="accentForeground" variant="body" weight="semibold">
						Send report
					</AppText>
				</GlassButton>
			</Animated.View>
		</View>
	);
}
