import { Link } from "expo-router";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { canAppleZoom } from "@/lib/apple-zoom";
import { playSoftPress } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { PIECES_COPY as C } from "../copy";
import type { Piece } from "../pieces-data";
import { statusLine } from "../pieces-model";
import { PieceCover } from "./piece-cover";

const COVER = 56;
const PRESS = 0.98;

/**
 * A piece's cover, title ("New" until its maker first plays it, #1005) and
 * status. Once it is ready, tapping it opens the
 * full-screen player (#1006): zoomed from the cover on iOS 18+, an ordinary
 * push with Reduce Motion or earlier.
 */
export function PieceHeading({ piece }: { piece: Piece }) {
	const reduced = useEffectiveReducedMotion();
	const ready = piece.state === "ready";
	const title = piece.title ?? piece.description;
	const cover = <PieceCover id={piece._id} making={!ready} size={COVER} />;
	const body = (zoom: boolean) => {
		const shownCover = zoom ? <Link.AppleZoom>{cover}</Link.AppleZoom> : cover;
		return (
			<View className="flex-row items-center gap-3">
				{shownCover}
				<View className="flex-1 gap-0.5">
					<View className="flex-row items-baseline gap-2">
						<AppText
							className="shrink"
							numberOfLines={1}
							testID="piece-title"
							variant="body"
							weight="semibold"
						>
							{title}
						</AppText>
						{piece.isNew ? (
							<AppText
								color="accentInk"
								testID="piece-new"
								variant="caption"
								weight="semibold"
							>
								{C.new}
							</AppText>
						) : null}
					</View>
					<AppText
						color="subtle"
						testID={ready ? "piece-status-ready" : "piece-status-wait"}
						variant="caption"
					>
						{statusLine(piece)}
					</AppText>
				</View>
			</View>
		);
	};
	if (!ready) {
		return body(false);
	}
	return (
		<Link
			asChild
			href={{ params: { id: piece._id }, pathname: "/pieces/[id]" }}
		>
			<Link.Trigger>
				<PressScale
					accessibilityHint={C.openHint}
					accessibilityLabel={title}
					accessibilityRole="link"
					haptic={playSoftPress}
					scaleTo={PRESS}
					testID="piece-open"
				>
					{body(!reduced && canAppleZoom())}
				</PressScale>
			</Link.Trigger>
		</Link>
	);
}
