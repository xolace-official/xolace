// PROTOTYPE (throwaway, wayfinder "Asking for a Xolacer and rating a chat, the seeker's
// side", #1290). Never merge to dev. The rating prompt, screen-level and outside the
// timeline (ADR 0015), three ways:
// - A: a sheet that rises by itself once, the first time the chat rests or ends (and from
//   the menu after). Changing a rating reopens it, prefilled.
// - B: a strip that sits on top of the resting / ended notice, stars inline: one tap rates.
//   Afterwards it shrinks to "You rated ★4 · Change".
// - C: a star pill under the header for as long as the chat can be rated, plus a closing
//   moment over the thread when the chat ends.
// All three hide until the chat holds 15 messages (`canRate` today).
import { useState } from "react";
import { Modal, Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../../parts/xolacer-avatar";
import { RatingPicker } from "../../../rate/rating-stars";
import { useProto } from "../proto-context";
import { COUNTERPART } from "../proto-fixtures";
import { Glass } from "./glass";
import { back } from "./header-shared";
import { headerHeight } from "./thread-header";

const STAR = { android: "star", ios: "star.fill" } as const;
const PRIVATE = "Only you and Xolace see your score.";

function useSeat(take: "a" | "b" | "c") {
	const { thread } = useProto();
	const { state } = thread;
	return state.seat?.take === take && state.canRate ? thread : null;
}

/** B: on top of the resting / ended notice, or wherever the menu asks for it. */
export function RateStrip() {
	const thread = useSeat("b");
	const [hidden, setHidden] = useState(false);
	const muted = useTokenColor("muted");
	if (!thread) {
		return null;
	}
	const { state, actions } = thread;
	const settled = state.composer === "resting" || state.composer === "ended";
	if (!(state.rateOpen || (settled && !hidden))) {
		return null;
	}
	if (state.myRating !== undefined && !state.rateOpen) {
		return (
			<Pressable
				className="mb-2 flex-row items-center justify-center gap-1"
				onPress={() => actions.setRateOpen(true)}
			>
				<AppText color="muted" variant="caption">
					You rated ★{state.myRating} ·
				</AppText>
				<AppText color="accentInk" variant="caption" weight="semibold">
					Change
				</AppText>
			</Pressable>
		);
	}
	return (
		<Animated.View
			className="mb-2"
			entering={FadeIn.duration(180)}
			exiting={FadeOut.duration(120)}
		>
			<Glass className="items-center gap-2 px-4 pt-3 pb-3.5" radius={24}>
				<View className="w-full flex-row items-center">
					<View className="w-5" />
					<AppText
						center
						className="flex-1"
						variant="callout"
						weight="semibold"
					>
						How was talking with {COUNTERPART.name}?
					</AppText>
					<Pressable
						accessibilityLabel="Not now"
						hitSlop={10}
						onPress={() => {
							setHidden(true);
							actions.setRateOpen(false);
						}}
					>
						<Icon
							color={muted}
							name={{ android: "close", ios: "xmark" }}
							size={14}
						/>
					</Pressable>
				</View>
				<RatingPicker onSelect={actions.rate} value={state.myRating} />
				<AppText color="muted" variant="caption">
					{PRIVATE}
				</AppText>
			</Glass>
		</Animated.View>
	);
}

/** A: the sheet. Rises once by itself on rest or end; the menu opens it any time after. */
export function RateSheet() {
	const thread = useSeat("a");
	const [choice, setChoice] = useState<number | undefined>(undefined);
	const insets = useSafeAreaInsets();
	if (!thread) {
		return null;
	}
	const { state, actions } = thread;
	const value = choice ?? state.myRating;
	const close = () => {
		setChoice(undefined);
		actions.setRateOpen(false);
	};
	return (
		<Modal
			animationType="slide"
			onRequestClose={close}
			transparent
			visible={state.rateOpen}
		>
			<Pressable className="flex-1 bg-black/30" onPress={close} />
			<View
				className="items-center rounded-t-[32px] bg-background px-6 pt-7"
				style={{ borderCurve: "continuous", paddingBottom: insets.bottom + 8 }}
			>
				<XolacerAvatar id={COUNTERPART.id} name={COUNTERPART.name} size={72} />
				<AppText center className="pt-4" variant="headline">
					How was talking with {COUNTERPART.name}?
				</AppText>
				<AppText center className="pt-2" color="muted" variant="footnote">
					{PRIVATE} You can change it from the chat's menu.
				</AppText>
				<View className="py-6">
					<RatingPicker onSelect={setChoice} value={value} />
				</View>
				<View className="w-full">
					<CtaButton
						disabled={value === undefined}
						haptic={playSoftPress}
						label={
							state.myRating === undefined ? "Send rating" : "Update rating"
						}
						onPress={() => {
							if (value !== undefined) {
								actions.rate(value);
								setChoice(undefined);
							}
						}}
					/>
				</View>
				<PressScale className="h-12 justify-center" onPress={close}>
					<AppText color="subtle" variant="body">
						Not now
					</AppText>
				</PressScale>
			</View>
		</Modal>
	);
}

/** C: a pill under the header while the chat can be rated; tapping drops the stars. */
export function RatePill() {
	const thread = useSeat("c");
	const { variant } = useProto();
	const insets = useSafeAreaInsets();
	const warning = useTokenColor("warning");
	const muted = useTokenColor("muted");
	if (!thread) {
		return null;
	}
	const { state, actions } = thread;
	const rated = state.myRating !== undefined;
	return (
		<View
			className="absolute right-3 items-end gap-2"
			pointerEvents="box-none"
			style={{ top: headerHeight(variant, insets.top) + 6 }}
		>
			<Glass
				className="h-9 flex-row items-center gap-1.5 px-3.5"
				label={rated ? `You rated ${state.myRating}. Change` : "Rate this chat"}
				onPress={() => actions.setRateOpen(!state.rateOpen)}
				radius={18}
			>
				<Icon color={rated ? warning : muted} name={STAR} size={13} />
				<AppText variant="footnote" weight="semibold">
					{rated ? state.myRating : "Rate"}
				</AppText>
			</Glass>
			{state.rateOpen && state.composer !== "ended" ? (
				<Animated.View
					entering={FadeIn.duration(160)}
					exiting={FadeOut.duration(120)}
				>
					<Glass
						className="w-[270px] items-center gap-2.5 px-4 py-4"
						radius={24}
					>
						<AppText center variant="callout" weight="semibold">
							How is talking with {COUNTERPART.name}?
						</AppText>
						<RatingPicker onSelect={actions.rate} value={state.myRating} />
						<AppText center color="muted" variant="caption">
							{PRIVATE} Change it any time.
						</AppText>
					</Glass>
				</Animated.View>
			) : null}
		</View>
	);
}

/** C: when the chat ends, a closing moment over the thread, rating included. */
export function EndedMoment() {
	const thread = useSeat("c");
	const [gone, setGone] = useState(false);
	const insets = useSafeAreaInsets();
	const background = useTokenColor("background");
	if (!thread || gone || thread.state.composer !== "ended") {
		return null;
	}
	const { state, actions } = thread;
	return (
		<Animated.View
			className="absolute inset-0 items-center justify-center px-8"
			entering={FadeIn.duration(260)}
			exiting={FadeOut.duration(200)}
			style={{ backgroundColor: background, paddingBottom: insets.bottom }}
		>
			<XolacerAvatar id={COUNTERPART.id} name={COUNTERPART.name} size={88} />
			<AppText center className="pt-5" variant="headline">
				Your chat with {COUNTERPART.name} has ended
			</AppText>
			<AppText center className="pt-2" color="muted" variant="callout">
				Thank you for reaching out. How was it?
			</AppText>
			<View className="py-7">
				<RatingPicker onSelect={actions.rate} value={state.myRating} />
			</View>
			<AppText center color="muted" variant="caption">
				{state.myRating === undefined ? PRIVATE : `Thanks. ${PRIVATE}`}
			</AppText>
			<View className="mt-8 w-full gap-1">
				<CtaButton label="Back to Connect" onPress={back} />
				<PressScale
					className="h-12 justify-center"
					onPress={() => setGone(true)}
				>
					<AppText center color="accentInk" variant="body">
						Read the chat
					</AppText>
				</PressScale>
			</View>
		</Animated.View>
	);
}
