// PROTOTYPE (throwaway, #1284). D3's composer, after Signal-Android's InputPanel: one
// rounded field holding the emoji button, the text and attach, beside a round button
// that's a mic while empty and send once there's text. It sits on a solid bar, not a
// fade (composer.tsx). Plain React Native on both platforms.
import { Pressable, TextInput, View } from "react-native";
import Animated, { ZoomIn, ZoomOut } from "react-native-reanimated";
import { Icon } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { useProto } from "../proto-context";

export function DroidComposerRow({
	canSend,
	onSend,
}: {
	canSend: boolean;
	onSend: () => void;
}) {
	const { thread } = useProto();
	const muted = useTokenColor("muted");
	const onAccent = useTokenColor("accent-foreground");
	return (
		<View className="flex-row items-end gap-2">
			<View className="min-h-12 flex-1 flex-row items-end rounded-[24px] bg-surface-secondary">
				<Pressable
					accessibilityLabel="Emoji"
					className="h-12 w-11 items-center justify-center"
				>
					<Icon
						color={muted}
						name={{ android: "mood", ios: "face.smiling" }}
						size={22}
					/>
				</Pressable>
				<TextInput
					className="max-h-[132px] flex-1 py-3 font-normal text-[17px] text-foreground leading-[22px]"
					multiline
					nativeID="proto-composer"
					onChangeText={thread.actions.setDraft}
					placeholder="Message"
					placeholderTextColor={muted}
					value={thread.state.draft}
				/>
				<Pressable
					accessibilityLabel="Attach"
					className="h-12 w-11 items-center justify-center"
				>
					<Icon
						color={muted}
						name={{ android: "attach_file", ios: "paperclip" }}
						size={22}
					/>
				</Pressable>
			</View>
			<Pressable
				accessibilityLabel={canSend ? "Send" : "Voice note"}
				className={cn(
					"h-12 w-12 items-center justify-center rounded-full",
					canSend ? "bg-accent" : "bg-surface-secondary"
				)}
				onPress={canSend ? onSend : undefined}
			>
				<Animated.View
					entering={ZoomIn.duration(140)}
					exiting={ZoomOut.duration(100)}
					key={canSend ? "send" : "mic"}
				>
					<Icon
						color={canSend ? onAccent : muted}
						name={
							canSend
								? { android: "send", ios: "paperplane.fill" }
								: { android: "mic", ios: "mic" }
						}
						size={22}
					/>
				</Animated.View>
			</Pressable>
		</View>
	);
}
