import { View } from "react-native";
import {
	Bone,
	Line,
	SKELETON,
	SkeletonBreath,
} from "@/components/shared/skeleton";
import { META_W, TITLE_W, widthAt } from "@/components/shared/skeleton-shapes";
import { COPY } from "@/features/explore/copy";
import { EXS } from "@/features/explore/explore-style";

const R = EXS.row;

export function RowsSkeleton({
	count = 6,
	bare,
}: {
	count?: number;
	bare?: boolean;
}) {
	const rows = Array.from({ length: count }, (_, i) => (
		<View
			className="flex-row items-center"
			// biome-ignore lint/suspicious/noArrayIndexKey: placeholder rows: a fixed count that never reorders
			key={i}
			style={{
				gap: R.gap,
				paddingHorizontal: R.padH,
				paddingVertical: R.padV,
			}}
		>
			<Bone h={R.art} r={R.artR} w={R.art} />
			<View className="flex-1 gap-0.5">
				<Line lh={21} w={widthAt(TITLE_W, i)} />
				<Line h={SKELETON.meta} lh={18} w={widthAt(META_W, i)} />
			</View>
		</View>
	));
	return bare ? (
		rows
	) : (
		<SkeletonBreath label={COPY.loading}>{rows}</SkeletonBreath>
	);
}
