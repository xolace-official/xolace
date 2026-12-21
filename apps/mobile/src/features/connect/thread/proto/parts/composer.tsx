// PROTOTYPE (throwaway, #1271). The composer's shell: a soft fade of the page behind it
// (Bluesky's non-glass ComposerContainer: page colour from 0 to 100%, so bubbles don't
// fight the glass), the reply/edit strip, the open row (composer-row.tsx), and the
// states that replace it (resting, locked, restricted). Grows to 6 lines.
import type { ReactNode, Ref } from "react";
import {
	type LayoutChangeEvent,
	Pressable,
	View,
	type ViewInstance,
} from "react-native";
import Animated, {
	FadeIn,
	FadeOut,
	LinearTransition,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { LinearGradient } from "@/components/shared/styled";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { useProto } from "../proto-context";
import { COUNTERPART } from "../proto-fixtures";
import { countGraphemes } from "../proto-model";
import type { ProtoThread } from "../use-proto-thread";
import { type Fallback, fallbackOf } from "../use-proto-thread";
import { ComposerRow } from "./composer-row";
import { ComposerRow as RnRow } from "./composer-row-rn";
import { DroidComposerRow } from "./droid-composer";
import { Glass } from "./glass";
import { back } from "./header-shared";
import { NativeComposerRow } from "./native-composer";
import { RateStrip } from "./seeker-rate";

const MAX_GRAPHEMES = 2000;

function Notice({
	title,
	body,
	cta,
	onCta,
}: {
	title: string;
	body: string;
	cta?: string;
	onCta?: () => void;
}) {
	return (
		<Glass className="items-center gap-1 px-5 py-3.5" radius={26}>
			<AppText variant="callout" weight="semibold">
				{title}
			</AppText>
			<AppText className="text-center" color="muted" variant="caption">
				{body}
			</AppText>
			{cta ? (
				<GlassButton
					className="mt-2 h-10 items-center justify-center px-5"
					fill="accent"
					onPress={onCta}
				>
					<AppText color="accentForeground" variant="callout" weight="semibold">
						{cta}
					</AppText>
				</GlassButton>
			) : null}
		</Glass>
	);
}

function notice(
	state: ProtoThread["state"],
	actions: ProtoThread["actions"]
): ReactNode | null {
	const { composer } = state;
	if (composer === "resting") {
		return (
			<Notice
				body={`You or ${COUNTERPART.name} rested this chat. Either of you can pick it back up.`}
				cta="Pick this back up"
				onCta={actions.pickBackUp}
				title="This chat is resting"
			/>
		);
	}
	if (composer === "seekerLimit") {
		// #1290: the server refused the pick-back-up (`seeker_limit`). v1 shows no upsell;
		// `hasPlus` only decides whether the slot for one exists later.
		return (
			<View className="gap-2">
				<Notice
					body={`You've got 3 chats going. Let one of them rest, then pick this one back up.`}
					cta="See your chats"
					onCta={back}
					title="You can't pick this up yet"
				/>
				{state.hasPlus ? null : <PlusSlot />}
			</View>
		);
	}
	if (composer === "ended") {
		return (
			<Notice
				body={`${COUNTERPART.name} ended this chat. You can still read it, and find someone else on the roster.`}
				cta="Find a Xolacer"
				onCta={back}
				title="This chat has ended"
			/>
		);
	}
	if (composer === "locked") {
		return (
			<Notice
				body="Xolace is looking at a report about this chat. You can still read it."
				title="This chat is locked"
			/>
		);
	}
	if (composer === "restricted") {
		return (
			<Notice
				body="You can send messages again on 24 Dec. Tap to see why."
				title="Your chats are paused"
			/>
		);
	}
	return null;
}

/** Where a Plus upsell would go on `seeker_limit` without Plus. Empty in v1. */
function PlusSlot() {
	return (
		<View className="items-center rounded-[18px] border border-separator border-dashed px-4 py-2">
			<AppText color="subtle" variant="caption">
				Plus upsell slot · later, not v1
			</AppText>
		</View>
	);
}

/** D's row, or the one each no-glass take draws. */
function TakeRow({
	fb,
	...props
}: {
	fb: Fallback | null;
	canSend: boolean;
	onSend: () => void;
}) {
	if (fb === "flat") {
		return <RnRow {...props} />;
	}
	if (fb === "native") {
		return <NativeComposerRow {...props} />;
	}
	if (fb === "droid") {
		return <DroidComposerRow {...props} />;
	}
	return <ComposerRow {...props} />;
}

export function Composer({
	ref,
	onLayout,
	bottom,
}: {
	ref: Ref<ViewInstance>;
	onLayout: (e: LayoutChangeEvent) => void;
	bottom: number;
}) {
	const { thread, variant } = useProto();
	const { state, actions } = thread;
	const fb = fallbackOf(variant);
	// #1284: Material and Signal sit the composer on a solid bar; D, D1 and D2 on iOS fade.
	const solid =
		fb === "droid" || (fb === "native" && process.env.EXPO_OS === "android");
	const muted = useTokenColor("muted");
	const page = useTokenColor("background");
	const length = countGraphemes(state.draft);
	const tooLong = length > MAX_GRAPHEMES;
	const canSend = state.draft.trim().length > 0 && !tooLong;
	const send = () => {
		if (!canSend) {
			return;
		}
		playSoftPress();
		actions.send(state.draft);
	};
	const strip = state.editing ?? state.replyTo;
	const replaced = notice(state, actions);
	return (
		<View
			className="absolute right-0 bottom-0 left-0 px-3 pt-3"
			onLayout={onLayout}
			ref={ref}
			style={{ paddingBottom: bottom }}
		>
			{solid ? (
				<View
					className="absolute right-0 left-0 border-separator border-t"
					pointerEvents="none"
					style={{ backgroundColor: page, bottom: -60, top: 0 }}
				/>
			) : (
				<LinearGradient
					colors={[`${page}00`, `${page}CC`, page]}
					locations={[0, 0.45, 1]}
					pointerEvents="none"
					style={{
						bottom: -60,
						left: 0,
						position: "absolute",
						right: 0,
						top: -24,
					}}
				/>
			)}
			{strip ? (
				<Animated.View
					className="mb-2"
					entering={FadeIn.duration(150)}
					exiting={FadeOut.duration(120)}
					layout={LinearTransition}
				>
					<Glass className="flex-row items-center gap-2 px-3 py-2" radius={18}>
						<View className="w-0.5 self-stretch rounded-full bg-accent" />
						<View className="flex-1">
							<AppText color="accentInk" variant="caption" weight="semibold">
								{state.editing
									? "Editing"
									: `Replying to ${strip.mine ? "yourself" : COUNTERPART.name}`}
							</AppText>
							<AppText color="muted" numberOfLines={1} variant="caption">
								{strip.text}
							</AppText>
						</View>
						<Pressable
							accessibilityLabel="Cancel"
							hitSlop={10}
							onPress={() =>
								state.editing ? actions.cancelEdit() : actions.setReplyTo(null)
							}
						>
							<Icon
								color={muted}
								name={{ android: "close", ios: "xmark.circle.fill" }}
								size={18}
							/>
						</Pressable>
					</Glass>
				</Animated.View>
			) : null}
			<RateStrip />
			{replaced ?? <TakeRow canSend={canSend} fb={fb} onSend={send} />}
			{tooLong ? (
				<AppText className="mt-1 ml-14" color="dangerInk" variant="caption">
					Too long: {length - MAX_GRAPHEMES} over
				</AppText>
			) : null}
		</View>
	);
}
