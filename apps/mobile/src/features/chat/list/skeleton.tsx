import { View } from "react-native";
import { Loading } from "@/components/shared/loading";
import {
	Bone,
	Line,
	SKELETON,
	SkeletonBreath,
} from "@/components/shared/skeleton";
import { widthAt } from "@/components/shared/skeleton-shapes";
import { COPY } from "../copy";
import { LEAD, Lined } from "../lined";

const ROWS = 10;
const NAMES = ["38%", "52%", "30%", "46%", "34%", "56%", "42%", "28%"] as const;
const PREVIEWS = [
	"86%",
	"70%",
	"92%",
	"64%",
	"80%",
	"74%",
	"88%",
	"60%",
] as const;

/** In the rows' own measures, so nothing moves as the chats arrive. */
export function ListSkeleton() {
	return (
		<Loading className="pt-24">
			<SkeletonBreath label={COPY.list.loading}>
				{Array.from({ length: ROWS }, (_, i) => (
					<View
						className="flex-row items-center gap-3 pl-4"
						// biome-ignore lint/suspicious/noArrayIndexKey: placeholder rows, a fixed count that never reorders
						key={i}
					>
						<Bone h={LEAD} r={LEAD / 2} w={LEAD} />
						<Lined>
							<View className="flex-row items-center">
								<View className="flex-1">
									<Line lh={21} w={widthAt(NAMES, i)} />
								</View>
								<Bone h={SKELETON.meta} w={34} />
							</View>
							<Line h={SKELETON.meta} lh={18} w={widthAt(PREVIEWS, i)} />
						</Lined>
					</View>
				))}
			</SkeletonBreath>
		</Loading>
	);
}
