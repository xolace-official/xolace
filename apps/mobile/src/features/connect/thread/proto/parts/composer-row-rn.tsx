// PROTOTYPE (throwaway, #1271). The React Native composer (Android, and iOS before 26), three ways, each from a reference:
// - iMessage (iOS 26): a glass + circle beside a glass capsule; the send arrow appears
//   inside the capsule only once there's text (chat-template's PromptInput is the same).
// - WhatsApp (iOS 26), for B: + circle, capsule, and a separate send circle tinted with
//   the brand colour (Bluesky's MessageComposer tints its send the same way).
// - Calm: one wide capsule holding +, the field and send (t3code's ThreadComposer).
import { Pressable, TextInput, View } from "react-native";
import Animated, { ZoomIn, ZoomOut } from "react-native-reanimated";
import { Icon } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { useProto } from "../proto-context";
import { COUNTERPART } from "../proto-fixtures";
import { composerOf, fallbackOf } from "../use-proto-thread";
import { Glass, HAS_GLASS } from "./glass";

const PLUS = { android: "add", ios: "plus" } as const;
const ARROW = { android: "arrow_upward", ios: "arrow.up" } as const;

function Field({ placeholder }: { placeholder: string }) {
	const { thread } = useProto();
	const muted = useTokenColor("muted");
	return (
		<TextInput
			className="max-h-[132px] flex-1 py-[9px] font-normal text-[17px] text-foreground leading-[22px]"
			multiline
			nativeID="proto-composer"
			onChangeText={thread.actions.setDraft}
			placeholder={placeholder}
			placeholderTextColor={muted}
			value={thread.state.draft}
		/>
	);
}

function InlineSend({
	canSend,
	onSend,
}: {
	canSend: boolean;
	onSend: () => void;
}) {
	const onAccent = useTokenColor("accent-foreground");
	if (!canSend) {
		return null;
	}
	return (
		<Animated.View
			entering={ZoomIn.duration(160)}
			exiting={ZoomOut.duration(120)}
		>
			<Pressable
				accessibilityLabel="Send"
				className="mb-[7px] h-[30px] w-[30px] items-center justify-center rounded-full bg-accent"
				hitSlop={8}
				onPress={onSend}
			>
				<Icon color={onAccent} name={ARROW} size={16} weight="bold" />
			</Pressable>
		</Animated.View>
	);
}

export function ComposerRow({
	canSend,
	onSend,
}: {
	canSend: boolean;
	onSend: () => void;
}) {
	const proto = useProto().variant;
	const variant = composerOf(proto);
	const glass = HAS_GLASS && fallbackOf(proto) === null;
	const muted = useTokenColor("muted");
	const fg = useTokenColor("foreground");
	const onAccent = useTokenColor("accent-foreground");

	if (variant === "calm") {
		return (
			<Glass
				className="min-h-[50px] flex-row items-end pr-[7px] pl-1"
				radius={25}
			>
				<View className="h-[50px] w-11 items-center justify-center">
					<Icon color={muted} name={PLUS} size={20} />
				</View>
				<View className="flex-1 flex-row items-end py-[3px]">
					<Field placeholder={`Write to ${COUNTERPART.name}…`} />
				</View>
				<Pressable
					accessibilityLabel="Send"
					className={cn(
						"mb-[7px] h-9 w-9 items-center justify-center rounded-full",
						canSend ? "bg-accent" : "bg-foreground/5"
					)}
					disabled={!canSend}
					hitSlop={8}
					onPress={onSend}
				>
					<Icon
						color={canSend ? onAccent : muted}
						name={ARROW}
						size={17}
						weight="bold"
					/>
				</Pressable>
			</Glass>
		);
	}

	const plus = (
		<Glass
			className="h-11 w-11 items-center justify-center"
			label="Add"
			onPress={() => undefined}
			radius={22}
		>
			<Icon color={fg} name={PLUS} size={20} />
		</Glass>
	);

	if (variant === "signal") {
		return (
			<View className="flex-row items-end gap-2">
				{plus}
				<Glass
					className="min-h-11 flex-row items-end pr-3 pl-4"
					flex
					radius={22}
				>
					<Field placeholder="Message" />
					<View className="mb-[11px] ml-2">
						<Icon
							color={muted}
							name={{ android: "mood", ios: "face.smiling" }}
							size={20}
						/>
					</View>
				</Glass>
				{/* Solid when it can send (WhatsApp's green circle): a glass tint set
				    after mount doesn't repaint, so the accent can't live on the glass.
				    Without glass it stays one button that only changes colour: swapping
				    it remounts the icon, which Android draws a beat late (a blank send). */}
				{glass ? (
					canSend ? (
						<Pressable
							accessibilityLabel="Send"
							className="h-11 w-11 items-center justify-center rounded-full bg-accent"
							hitSlop={6}
							onPress={onSend}
						>
							<Icon
								color={onAccent}
								name={{ android: "send", ios: "paperplane.fill" }}
								size={18}
							/>
						</Pressable>
					) : (
						<Glass
							className="h-11 w-11 items-center justify-center"
							radius={22}
						>
							<Icon
								color={muted}
								name={{ android: "send", ios: "paperplane.fill" }}
								size={18}
							/>
						</Glass>
					)
				) : (
					<Pressable
						accessibilityLabel="Send"
						className={cn(
							"h-11 w-11 items-center justify-center rounded-full",
							canSend ? "bg-accent" : "border border-foreground/10 bg-surface"
						)}
						disabled={!canSend}
						hitSlop={6}
						onPress={onSend}
					>
						<Icon
							color={canSend ? onAccent : muted}
							name={{ android: "send", ios: "paperplane.fill" }}
							size={18}
						/>
					</Pressable>
				)}
			</View>
		);
	}

	// iMessage
	return (
		<View className="flex-row items-end gap-2">
			{plus}
			<Glass
				className="min-h-11 flex-row items-end pr-[7px] pl-4"
				flex
				radius={22}
			>
				<Field placeholder="Message" />
				{canSend ? (
					<InlineSend canSend={canSend} onSend={onSend} />
				) : (
					<View className="mb-[11px] ml-2">
						<Icon
							color={muted}
							name={{ android: "mic", ios: "mic" }}
							size={19}
						/>
					</View>
				)}
			</Glass>
		</View>
	);
}
