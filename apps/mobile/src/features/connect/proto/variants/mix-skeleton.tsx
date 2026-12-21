// PROTOTYPE (throwaway, #1275). D's loading state, drawn in D's own measures so nothing shifts when
// the chats arrive: the Archived row's icon column, the pinned Xolace row, then chat rows with the
// 52 pt avatar, a name and a time on one line, a preview under it, and the hairline starting at
// the text column (none in E). It fills the screen, so no gap opens under the search field.
import type { ReactNode } from "react";
import { View } from "react-native";
import {
	Bone,
	Line,
	SKELETON,
	SkeletonBreath,
} from "@/components/shared/skeleton";
import { widthAt } from "@/components/shared/skeleton-shapes";
import { Lined } from "./mix-top";

const CHAT_ROWS = 8;
const NAME_W = [
	"38%",
	"52%",
	"30%",
	"46%",
	"34%",
	"56%",
	"42%",
	"28%",
] as const;
const PREVIEW_W = [
	"86%",
	"70%",
	"92%",
	"64%",
	"80%",
	"74%",
	"88%",
	"60%",
] as const;

/** One row: what sits in the avatar column, then the two text lines on the row's hairline. */
function Row({
	lead,
	name,
	preview,
	second,
	time = true,
}: {
	lead: ReactNode;
	name: `${number}%`;
	preview?: `${number}%`;
	/** The pinned row's preview runs to two lines. */
	second?: `${number}%`;
	time?: boolean;
}) {
	return (
		<View className="flex-row items-center gap-3 pl-4">
			<View className="size-[52px] items-center justify-center">{lead}</View>
			<Lined>
				<View className="flex-row items-center">
					<View className="flex-1">
						<Line lh={21} w={name} />
					</View>
					{time ? <Bone h={SKELETON.meta} w={34} /> : null}
				</View>
				{preview ? <Line h={SKELETON.meta} lh={18} w={preview} /> : null}
				{second ? <Line h={SKELETON.meta} lh={18} w={second} /> : null}
			</Lined>
		</View>
	);
}

export function MixSkeleton() {
	return (
		<SkeletonBreath label="Loading your conversations">
			<Row lead={<Bone h={22} r={6} w={24} />} name="28%" time={false} />
			<Row
				lead={<Bone h={52} r={26} w={52} />}
				name="24%"
				preview="90%"
				second="58%"
			/>
			{Array.from({ length: CHAT_ROWS }, (_, i) => (
				<Row
					// biome-ignore lint/suspicious/noArrayIndexKey: placeholder rows: a fixed count that never reorders
					key={i}
					lead={<Bone h={52} r={26} w={52} />}
					name={widthAt(NAME_W, i)}
					preview={widthAt(PREVIEW_W, i)}
				/>
			))}
		</SkeletonBreath>
	);
}
