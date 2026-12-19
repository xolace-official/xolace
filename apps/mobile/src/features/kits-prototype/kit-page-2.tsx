// PROTOTYPE (#1192) kit page 2: the person first, then the items one card at a time.
import { ScrollView, useWindowDimensions, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import { KIND_LABEL } from "./fixtures";
import { ItemDetails } from "./kit-page-1";
import { actionLine, KindIcon, KitCover } from "./parts";
import {
	isVouched,
	type Maker,
	remixLine,
	SHELF_COPY,
	type ShelfKit,
} from "./shelf-fixtures";
import { explainVouched, MakerLine } from "./shelf-parts";

function initial(m: Maker): string {
	if (m.kind === "user" || m.kind === "xolacer") {
		return m.name[0];
	}
	return m.kind === "partner" ? m.partner[0] : "X";
}

export function PersonCard({ kit }: { kit: ShelfKit }) {
	const ink = useTokenColor("accent-ink");
	return (
		<View className="gap-3 rounded-card bg-surface p-4">
			<View className="flex-row items-center gap-3">
				<View className="h-12 w-12 items-center justify-center rounded-full bg-accent-wash">
					<AppText color="accentInk" variant="headline">
						{initial(kit.maker)}
					</AppText>
				</View>
				<View className="flex-1">
					<AppText color="muted" variant="caption">
						Made by
					</AppText>
					<MakerLine maker={kit.maker} size="callout" />
				</View>
			</View>
			{kit.note ? <AppText variant="quote">{`“${kit.note}”`}</AppText> : null}
			{isVouched(kit.maker) ? (
				<PressScale
					className="flex-row items-center gap-1.5"
					onPress={explainVouched}
				>
					<Icon
						color={ink}
						name={{ android: "verified", ios: "checkmark.seal.fill" }}
						size={14}
					/>
					<AppText color="accentInk" variant="footnote">
						{`${SHELF_COPY.vouched}: we know who made this`}
					</AppText>
				</PressScale>
			) : null}
		</View>
	);
}

/** Page 2's items: one card each, swiped sideways. */
export function ItemCards({ kit }: { kit: ShelfKit }) {
	const { width } = useWindowDimensions();
	const card = width - 56;
	return (
		<ScrollView
			contentContainerClassName="gap-3 px-4"
			decelerationRate="fast"
			horizontal
			showsHorizontalScrollIndicator={false}
			snapToInterval={card + 12}
		>
			{kit.items.map((i, n) => (
				<View
					className="gap-3 rounded-card border border-border p-4"
					key={i.key}
					style={{ width: card }}
				>
					<View className="flex-row items-center gap-3">
						<KindIcon item={i} />
						<AppText color="muted" variant="caption">
							{`${n + 1} of ${kit.items.length} · ${
								i.kind === "plain" ? actionLine(i) : KIND_LABEL[i.kind]
							}`}
						</AppText>
					</View>
					<AppText variant="headline">{i.name}</AppText>
					<ItemDetails item={i} />
				</View>
			))}
		</ScrollView>
	);
}

export function KitPage2({ kit }: { kit: ShelfKit }) {
	const remix = remixLine(kit);
	return (
		<View className="gap-6 pt-2">
			<View className="items-center gap-2 px-4">
				<KitCover cover={kit.cover} size={88} />
				<AppText center variant="headlineL">
					{kit.name}
				</AppText>
				<AppText center color="muted" variant="callout">
					{`For ${kit.forWhen.charAt(0).toLowerCase()}${kit.forWhen.slice(1)}`}
				</AppText>
				{remix ? (
					<AppText center color="subtle" variant="caption">
						{remix}
					</AppText>
				) : null}
			</View>
			<View className="px-4">
				<PersonCard kit={kit} />
			</View>
			<View className="gap-3">
				<AppText className="px-4" variant="headline">
					{`${kit.items.length} things to try`}
				</AppText>
				<ItemCards kit={kit} />
			</View>
		</View>
	);
}
