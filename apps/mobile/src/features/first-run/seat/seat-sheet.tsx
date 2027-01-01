import { useRef } from "react";
import {
	type GestureResponderEvent,
	Pressable,
	ScrollView,
	type ScrollViewInstance,
	View,
} from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { AppText } from "@/components/shared/app-text";
import { SEAT } from "../copy";
import { clamp, ease, type Stage, seg } from "../first-run-motion";
import { ink } from "../first-run-palette";
import { onSeat, type SEng } from "../story/story-scene";
import type { AuthProvider } from "../use-sign-in";
import { SeatButton } from "./seat-button";
import { SeatGiftLink } from "./seat-gift-link";
import { seatAge, seatedOut } from "./seat-in";
import { seatProviders } from "./seat-providers";
import { SeatTerms } from "./seat-terms";
import { SeatWords } from "./seat-words";

/** Where Flux and the empty seat are, for a screen reader: the dots themselves are silent. */
const ART = { height: 330, left: 20, top: 120, width: 350 };
const BACK_LEFT = 10;
const BACK_TOP = 54;
const BACK_H = 44;
const BACK_TEXT_MAX = 2;
/** Where the column ends, in board points, so it stays by the picture on a tall phone. */
const COLUMN_FOOT = 800;
const BOTTOM_GAP = 12;
/** The heights on the board a sign-in button can be at. */
const BUTTONS = { from: 480, to: 790 };
const PROVIDERS = seatProviders();

interface Props {
	eng: SharedValue<SEng>;
	onBack: () => void;
	onSignIn: (provider: AuthProvider, coalY: number) => void;
	open: boolean;
	seated: boolean;
	signing: AuthProvider | null;
	stage: Stage;
}

export function SeatSheet({
	eng,
	stage,
	open,
	signing,
	seated,
	onBack,
	onSignIn,
}: Props) {
	const insets = useSafeAreaInsets();
	const column = useRef<ScrollViewInstance>(null);
	const layer = useAnimatedStyle(() => ({ opacity: onSeat(eng.get()) }));
	const back = useAnimatedStyle(() => {
		const e = eng.get();
		const arrived = e.rm ? 1 : ease(seg(seatAge(e), 450, 850));
		return { opacity: arrived * (1 - seatedOut(e)) };
	});
	const foot = Math.max(
		insets.bottom + BOTTOM_GAP,
		stage.H - stage.dy - COLUMN_FOOT
	);
	const tappedAt = (press: GestureResponderEvent) =>
		clamp(
			press.nativeEvent.pageY / stage.s - stage.dy,
			BUTTONS.from,
			BUTTONS.to
		);
	return (
		<Animated.View
			accessibilityElementsHidden={!open}
			className="absolute inset-0"
			importantForAccessibility={open ? "auto" : "no-hide-descendants"}
			pointerEvents={open ? "box-none" : "none"}
			style={layer}
		>
			<View
				accessibilityLabel={SEAT.fluxLabel}
				accessibilityRole="image"
				accessible
				className="absolute"
				pointerEvents="none"
				style={{
					...ART,
					left: ART.left + stage.dx,
					top: ART.top + stage.dy,
				}}
			/>
			<ScrollView
				alwaysBounceVertical={false}
				className="absolute bottom-0"
				contentContainerClassName="grow justify-end gap-2.5 px-6"
				contentContainerStyle={{ paddingBottom: foot }}
				onContentSizeChange={() =>
					column.current?.scrollToEnd({ animated: false })
				}
				ref={column}
				showsVerticalScrollIndicator={false}
				style={{
					left: stage.inset,
					right: stage.inset,
					top: stage.dy + BACK_TOP + BACK_H,
				}}
			>
				<View className="mb-3">
					<SeatWords eng={eng} seated={seated} />
				</View>
				{PROVIDERS.map((provider) => (
					<SeatButton
						busy={signing === provider}
						disabled={signing !== null}
						eng={eng}
						key={provider}
						onPress={(press) => onSignIn(provider, tappedAt(press))}
						provider={provider}
					/>
				))}
				<View className="mt-2 gap-3.5">
					<SeatGiftLink disabled={signing !== null} eng={eng} />
					<SeatTerms eng={eng} />
				</View>
			</ScrollView>
			<Animated.View
				className="absolute"
				style={[
					{
						left: stage.inset + BACK_LEFT,
						minHeight: BACK_H,
						top: stage.dy + BACK_TOP,
					},
					back,
				]}
			>
				<Pressable
					accessibilityRole="button"
					accessibilityState={{ disabled: signing !== null }}
					className="min-h-11 flex-row items-center gap-1.5 px-3.5"
					disabled={signing !== null}
					onPress={onBack}
				>
					<Svg
						fill="none"
						height={15}
						stroke={ink(0.8)}
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth={2.6}
						viewBox="0 0 24 24"
						width={15}
					>
						<Path d="M15 6l-6 6 6 6" />
					</Svg>
					<AppText
						color="nightInk"
						maxFontSizeMultiplier={BACK_TEXT_MAX}
						numberOfLines={1}
						variant="callout"
						weight="medium"
					>
						{SEAT.back}
					</AppText>
				</Pressable>
			</Animated.View>
		</Animated.View>
	);
}
