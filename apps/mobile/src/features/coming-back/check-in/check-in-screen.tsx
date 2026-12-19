import { useNavigation } from "expo-router";
import {
	type ComponentRef,
	type ReactNode,
	useEffect,
	useEffectEvent,
	useRef,
	useState,
} from "react";
import {
	type LayoutChangeEvent,
	ScrollView,
	useWindowDimensions,
	View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Loading } from "@/components/shared/loading";
import { useScheme } from "@/design/scheme";
import { MoveDaySheet } from "@/features/coming-back/check-in/move-day-sheet";
import { cn } from "@/lib/cn";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";
import { KeyboardSpacer } from "@/lib/keyboard/keyboard-spacer";
import { useTokenColor } from "@/lib/use-token-color";
import { useCheckIn } from "../check-in-data";
import type { WaitingCard } from "../coming-back-model";
import type { CheckInPick } from "../copy";
import { leaveCheckIn } from "../leave-check-in";
import { CheckInCards } from "./check-in-cards";
import { CheckInHead } from "./check-in-head";
import { OwnStep } from "./own-step";
import { PANEL_MAX, usePanelRise } from "./panel-rise";
import { PlacesStep } from "./places-step";
import { ReflectiveStep } from "./reflective-step";

const PANEL_BOTTOM = 26;
const SHEET = "rounded-t-[34px] border-continuous bg-surface";
const PAD = "gap-3 px-5 pt-5.5";
const SHEET_SHADOW = {
	shadowOffset: { height: -10, width: 0 },
	shadowOpacity: 0.3,
	shadowRadius: 15,
} as const;

interface Props {
	offer?: (answer: CheckInPick, card: WaitingCard) => ReactNode;
}

export function CheckInScreen({ offer }: Props) {
	const { state, actions } = useCheckIn();
	const { reduced, picked } = state;
	const dark = useScheme() === "dark";
	const insets = useSafeAreaInsets();
	const { height } = useWindowDimensions();
	const navigation = useNavigation();
	const shadow = useTokenColor("check-in-shadow");
	const scroll = useRef<ComponentRef<typeof KeyboardAwareScrollView>>(null);
	const [pageH, setPageH] = useState(0);
	const [headH, setHeadH] = useState(0);
	const [stepH, setStepH] = useState<number | null>(null);

	const missing = state.card === null && !state.loading;
	// biome-ignore lint/plugin/no-unreasoned-effect: leaves the check-in (the router) when its card is gone.
	useEffect(() => {
		if (missing) {
			leaveCheckIn();
		}
	}, [missing]);

	const leaving = useEffectEvent(actions.leaving);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the check-in it's leaving when the native stack starts closing it, or it unmounts.
	useEffect(() => {
		// Native stack's own event (not in the generic navigation's event map).
		const off = navigation.addListener(
			"transitionStart" as never,
			(e: { data?: { closing?: boolean } }) => {
				if (e.data?.closing) {
					leaving();
				}
			}
		);
		return () => {
			off();
			leaving();
		};
	}, [navigation]);

	// Held back while the server decides what memory adds to it (#1108).
	const step =
		picked && picked !== "vent" && !state.stepLoading ? picked : null;
	const toTop = () => scroll.current?.scrollTo({ animated: !reduced, y: 0 });

	const panelStyle = usePanelRise(step !== null, reduced, height);

	const flow =
		step !== null && stepH !== null && pageH > 0 && headH + stepH > pageH;
	const { card } = state;
	let content: ReactNode = null;
	if (card && step) {
		const slot = offer?.(step, card);
		if (step === "lighter" || step === "processed") {
			content = <ReflectiveStep answer={step} offer={slot} />;
		} else if (state.nextStep) {
			content = (
				<OwnStep answer={step} nextStep={state.nextStep} offer={slot} />
			);
		} else {
			content = <PlacesStep answer={step} offer={slot} />;
		}
	}
	const pad = { paddingBottom: Math.max(PANEL_BOTTOM, insets.bottom) } as const;
	const sheet = { shadowColor: shadow, ...SHEET_SHADOW } as const;

	if (missing) {
		return null;
	}
	const paper = cn("flex-1", dark ? "bg-background" : "bg-check-in-paper");
	if (!card) {
		// A linked card still loading: the paper, nothing on it yet.
		return (
			<View className={cn(paper, "justify-center")}>
				<Loading>{null}</Loading>
			</View>
		);
	}
	return (
		<View
			className={paper}
			onLayout={(e: LayoutChangeEvent) => setPageH(e.nativeEvent.layout.height)}
		>
			{/* Only the flowing panel is in here; the docked one makes its own room below. */}
			<KeyboardAwareScrollView
				bottomOffset={KEYBOARD_GAP}
				bounces={false}
				contentContainerClassName="grow"
				enabled={flow}
				keyboardShouldPersistTaps="handled"
				ref={scroll}
				scrollEnabled={!step || flow}
				showsVerticalScrollIndicator={false}
			>
				<View
					onLayout={(e: LayoutChangeEvent) =>
						setHeadH(e.nativeEvent.layout.height)
					}
				>
					<CheckInHead />
				</View>
				<View className="flex-1" />
				<View className={cn(flow && "absolute inset-x-0 bottom-0")}>
					<CheckInCards onPicked={toTop} />
				</View>
				{flow ? (
					<Animated.View
						className={cn("mt-2", SHEET, PAD)}
						style={[sheet, pad, panelStyle]}
					>
						{content}
					</Animated.View>
				) : null}
			</KeyboardAwareScrollView>
			{step && !flow ? (
				<Animated.View
					className={cn("absolute inset-x-0 bottom-0", SHEET)}
					style={[{ maxHeight: height * PANEL_MAX }, sheet, panelStyle]}
				>
					<ScrollView
						bounces={false}
						className="shrink"
						contentContainerClassName={PAD}
						contentContainerStyle={pad}
						keyboardShouldPersistTaps="handled"
						onContentSizeChange={(_w, h) => setStepH((v) => v ?? h)}
					>
						{content}
					</ScrollView>
					{/* The panel is pinned to the bottom, so padding the page can't lift it. */}
					<KeyboardSpacer />
				</Animated.View>
			) : null}
			<MoveDaySheet />
		</View>
	);
}
