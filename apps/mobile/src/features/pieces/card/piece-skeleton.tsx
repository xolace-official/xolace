import { SkeletonGroup } from "heroui-native";
import { View } from "react-native";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { PIECES_COPY as C } from "../copy";

/** The cover's side and corner, as `PieceHeading` draws them. */
const COVER = 56;
const COVER_RADIUS = 12;

/**
 * Where pieces will be while the list loads: `count` cards shaped like
 * `PieceCard` (the words, cover, title and status, then the player), with
 * HeroUI's shimmer; still under reduced motion.
 */
export function PieceSkeleton({
	count = 3,
	testID = "pieces-loading",
}: {
	count?: number;
	testID?: string;
}) {
	const reduced = useEffectiveReducedMotion();
	// The group hands its own props to every item, so the label sits on a wrapper.
	return (
		<View accessibilityLabel={C.loading} accessible testID={testID}>
			<SkeletonGroup isLoading variant={reduced ? "none" : "shimmer"}>
				{Array.from({ length: count }, (_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: placeholder rows: a fixed count that never reorders
					<View className="gap-2.5 py-3" key={i}>
						<SkeletonGroup.Item className="h-3 w-3/4 rounded-full" />
						<View className="flex-row items-center gap-3">
							<SkeletonGroup.Item
								style={{
									borderRadius: COVER_RADIUS,
									height: COVER,
									width: COVER,
								}}
							/>
							<View className="flex-1 gap-2">
								<SkeletonGroup.Item className="h-4 w-1/2 rounded-full" />
								<SkeletonGroup.Item className="h-3 w-1/3 rounded-full" />
							</View>
						</View>
						<SkeletonGroup.Item className="h-11 w-full rounded-full" />
					</View>
				))}
			</SkeletonGroup>
		</View>
	);
}
