import { useRef } from "react";
import { ScrollView, type ScrollViewInstance, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { InkButton } from "@/features/intake/v2/cards/ink-button";
import { LevelBars } from "@/features/intake/v2/cards/level-bars";
import { INTAKE_COPY } from "@/features/intake/v2/copy";
import { formatTime } from "@/lib/format-time";

const COPY = INTAKE_COPY.listen;

export interface Take {
	listening: boolean;
	seconds: number;
	stop: () => void;
	stopping: boolean;
	transcript: string;
}

/** What they say, written on the card as they say it. */
export function ListenCard({ take }: { take: Take }) {
	const scroll = useRef<ScrollViewInstance | null>(null);
	return (
		<View className="flex-1 px-3.5 pt-7 pb-3.5">
			<View className="flex-row justify-between px-[18px]">
				<AppText
					accessibilityRole="header"
					className="text-intake-ink-2"
					variant="body"
					weight="semibold"
				>
					{take.listening || take.stopping ? COPY.title : COPY.gettingReady}
				</AppText>
				<AppText
					className="text-intake-ink-2"
					style={{ fontVariant: ["tabular-nums"] }}
					variant="callout"
					weight="medium"
				>
					{formatTime(take.seconds)}
				</AppText>
			</View>
			<ScrollView
				className="mt-5 flex-1"
				contentContainerClassName="px-[18px]"
				onContentSizeChange={() => scroll.current?.scrollToEnd()}
				ref={scroll}
				showsVerticalScrollIndicator={false}
			>
				<AppText
					accessibilityLiveRegion="polite"
					className={
						take.transcript
							? "text-[26px] text-intake-ink leading-9"
							: "text-[26px] text-intake-ink-2 leading-9"
					}
					variant="compose"
					weight="medium"
				>
					{take.transcript || COPY.hint}
				</AppText>
			</ScrollView>
			<View className="py-3">
				<LevelBars />
			</View>
			<InkButton
				disabled={take.stopping}
				label={COPY.done}
				onPress={take.stop}
			/>
		</View>
	);
}
