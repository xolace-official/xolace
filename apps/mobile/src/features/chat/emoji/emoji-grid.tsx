import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { useRef } from "react";
import { Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { tap } from "@/lib/haptics";
import { COPY } from "../copy";
import {
	COLUMNS,
	type EmojiGroup,
	type EmojiRow,
	emojiHere,
} from "./emoji-rows";

const ROW = 42;
const HEADING = 30;
const PAD = 8;
/** What stands for each group in the row of them below the grid. */
const STANDS_FOR: Record<EmojiGroup, string> = {
	activities: "⚽",
	flags: "🏁",
	food: "🍎",
	nature: "🐻",
	objects: "💡",
	people: "👋",
	smileys: "😀",
	symbols: "🔣",
	travel: "🚗",
};
const keyOf = (row: EmojiRow) => row.id;
const heightOf = (row: EmojiRow) => (row.kind === "group" ? HEADING : ROW);
const kindOf = (row: EmojiRow) => row.kind;

/**
 * Every emoji this phone can draw, and a row of buttons that go to each group. A screen reader has
 * its own name for each emoji, in the phone's language. It fills what it is in.
 */
export function EmojiGrid({
	onPick,
	radius,
	width,
}: {
	onPick: (emoji: string) => void;
	radius: number;
	width: number;
}) {
	const { groups, rows } = emojiHere();
	const list = useRef<LegendListRef | null>(null);
	const cell = (width - PAD * 2) / COLUMNS;
	return (
		<View
			className="flex-1 overflow-hidden"
			style={{ borderCurve: "continuous", borderRadius: radius }}
			testID="emoji-grid"
		>
			<LegendList
				className="flex-1"
				contentContainerStyle={{ paddingHorizontal: PAD }}
				data={rows}
				estimatedItemSize={ROW}
				getFixedItemSize={heightOf}
				getItemType={kindOf}
				keyboardShouldPersistTaps="always"
				keyExtractor={keyOf}
				recycleItems
				ref={list}
				renderItem={({ item }) =>
					item.kind === "group" ? (
						<View
							className="justify-end px-1.5 pb-1"
							style={{ height: HEADING }}
						>
							<AppText
								accessibilityRole="header"
								allowFontScaling={false}
								color="muted"
								variant="caption"
								weight="semibold"
							>
								{COPY.emoji[item.name]}
							</AppText>
						</View>
					) : (
						<View className="flex-row">
							{item.emoji.map((emoji) => (
								<Pressable
									accessibilityLabel={emoji}
									accessibilityRole="button"
									className="items-center justify-center rounded-xl active:bg-foreground/10"
									key={emoji}
									onPress={() => onPick(emoji)}
									style={{ height: ROW, width: cell }}
								>
									<Glyph emoji={emoji} />
								</Pressable>
							))}
						</View>
					)
				}
				showsVerticalScrollIndicator={false}
			/>
			<View className="flex-row border-separator border-t px-2">
				{groups.map(({ at, name }) => (
					<Pressable
						accessibilityLabel={COPY.emoji[name]}
						accessibilityRole="button"
						className="h-10 flex-1 items-center justify-center active:opacity-60"
						key={name}
						onPress={() => {
							tap();
							list.current?.scrollToIndex({ animated: false, index: at });
						}}
						testID={`emoji-${name}`}
					>
						<Glyph emoji={STANDS_FOR[name]} small />
					</Pressable>
				))}
			</View>
		</View>
	);
}

function Glyph({ emoji, small }: { emoji: string; small?: boolean }) {
	return (
		<AppText
			allowFontScaling={false}
			className={
				small ? "text-[17px] leading-[24px]" : "text-[27px] leading-[34px]"
			}
			variant="body"
		>
			{emoji}
		</AppText>
	);
}
