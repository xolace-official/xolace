import { View } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { LinearGradient } from "@/components/shared/styled";
import type { FaceHandle } from "@/components/xolace-face/use-face";
import { XolaceFace } from "@/components/xolace-face/xolace-face";
import { clearOf } from "@/design/clear-of";
import { REDUCED_FADE_MS } from "@/design/springs";
import { useTokenColor } from "@/lib/use-token-color";
import { clamp01 } from "../arrival/arrival-time";
import { COPY } from "../copy";
import { EASE } from "../peers-ease";
import { LAYOUT, MOTION, T } from "../peers-look";

const H = LAYOUT.header;
const F = LAYOUT.footer;
const FACE_BREATH = { rise: 1.5, sx: 0.03, sy: 0.06 } as const;

interface HeaderProps {
	breath: SharedValue<number>;
	face: FaceHandle;
	late: boolean;
	top: number;
}

export function PeersHeader({ top, face, late, breath }: HeaderProps) {
	const breathe = useAnimatedStyle(() => {
		const v = breath.get();
		return {
			transform: [
				{ translateY: -FACE_BREATH.rise * v },
				{ scaleX: 1 + FACE_BREATH.sx * v },
				{ scaleY: 1 + FACE_BREATH.sy * v },
			],
		};
	});
	return (
		<View
			accessibilityElementsHidden
			className="absolute z-20 items-center justify-center"
			importantForAccessibility="no-hide-descendants"
			pointerEvents="none"
			style={{ height: H.button, left: H.side, right: H.side, top }}
		>
			<Animated.View
				style={[
					{ height: H.face, transformOrigin: "50% 92%", width: H.face },
					breathe,
				]}
			>
				<XolaceFace
					face={face}
					palette={late ? "ember" : undefined}
					size={H.face}
				/>
			</Animated.View>
		</View>
	);
}

interface FooterProps {
	arrive: SharedValue<number>;
	hint: boolean;
	onDone: () => void;
	reduced: boolean;
	ui: boolean;
}

export function PeersFooter({
	arrive,
	ui,
	hint,
	reduced,
	onDone,
}: FooterProps) {
	const page = useTokenColor("background");
	const shown = useAnimatedStyle(() => {
		const e = arrive.get() - T.first;
		let opacity = 0;
		if (e > 0) {
			opacity = reduced
				? clamp01(e / REDUCED_FADE_MS)
				: EASE.css(clamp01(e / MOTION.doneMs));
		}
		return { opacity };
	});
	return (
		<>
			<View
				className="absolute inset-x-0 bottom-0 z-20"
				pointerEvents="none"
				style={{ height: F.fade }}
			>
				<LinearGradient
					className="flex-1"
					colors={[clearOf(page), page, page]}
					locations={[0, F.fadeAt, 1]}
				/>
			</View>
			<Animated.View
				accessibilityElementsHidden={!ui}
				className="absolute z-21"
				importantForAccessibility={ui ? "auto" : "no-hide-descendants"}
				pointerEvents={ui ? "auto" : "none"}
				style={[{ bottom: F.bottom, left: F.side, right: F.side }, shown]}
			>
				<CtaButton label={COPY.done} onPress={onDone} />
			</Animated.View>
			{hint ? (
				<Animated.View
					className="absolute inset-x-0 z-21"
					pointerEvents="none"
					style={[{ bottom: F.hintBottom }, shown]}
				>
					<AppText
						center
						color="subtle"
						style={{ fontSize: F.hint }}
						variant="footnote"
					>
						{COPY.hint}
					</AppText>
				</Animated.View>
			) : null}
		</>
	);
}
