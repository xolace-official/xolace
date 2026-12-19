// PROTOTYPE (#1192) kit page 1: the kit first, items to look through, the maker below.
import { useState } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { KIND_LABEL, type ProtoItem } from "./fixtures";
import { actionLine, KindIcon, KitCover } from "./parts";
import { makerLine, remixLine, type ShelfKit } from "./shelf-fixtures";
import { MakerLine } from "./shelf-parts";

export function ItemDetails({ item }: { item: ProtoItem }) {
	return (
		<View className="gap-2">
			<View>
				<AppText color="muted" variant="caption">
					When to use it
				</AppText>
				<AppText variant="callout">{item.whenToUse}</AppText>
			</View>
			{item.steps.length > 0 ? (
				<View>
					<AppText color="muted" variant="caption">
						Steps
					</AppText>
					{item.steps.map((s, i) => (
						<AppText key={s} variant="callout">{`${i + 1}. ${s}`}</AppText>
					))}
				</View>
			) : null}
			<View>
				<AppText color="muted" variant="caption">
					How you can tell it worked
				</AppText>
				<AppText variant="callout">{item.howToTell}</AppText>
			</View>
		</View>
	);
}

function ItemRow({ item }: { item: ProtoItem }) {
	const [open, setOpen] = useState(false);
	return (
		<PressScale
			className="gap-2 border-border border-b py-3"
			onPress={() => setOpen(!open)}
		>
			<View className="flex-row items-center gap-3">
				<KindIcon item={item} />
				<View className="flex-1">
					<AppText variant="callout" weight="semibold">
						{item.name}
					</AppText>
					<AppText color="muted" variant="footnote">
						{item.kind === "plain" ? actionLine(item) : KIND_LABEL[item.kind]}
					</AppText>
				</View>
				<AppText color="subtle" variant="headline">
					{open ? "−" : "+"}
				</AppText>
			</View>
			{open ? (
				<View className="pl-12">
					<ItemDetails item={item} />
				</View>
			) : null}
		</PressScale>
	);
}

/** Page 1's top: cover beside name and maker, then "For when" and the need pill. */
export function KitTop({ kit }: { kit: ShelfKit }) {
	const remix = remixLine(kit);
	return (
		<>
			<View className="flex-row gap-4">
				<KitCover cover={kit.cover} size={104} />
				<View className="flex-1 justify-center gap-1">
					<AppText variant="headlineL">{kit.name}</AppText>
					<MakerLine maker={kit.maker} size="callout" />
					{remix ? (
						<AppText color="subtle" variant="caption">
							{remix}
						</AppText>
					) : null}
				</View>
			</View>
			<View className="gap-2">
				<AppText color="muted" variant="overline">
					FOR WHEN
				</AppText>
				<AppText variant="body">{kit.forWhen}</AppText>
				<View className="flex-row flex-wrap gap-2">
					{kit.needs.map((n) => (
						<View className="rounded-full bg-surface px-3 py-1" key={n}>
							<AppText variant="footnote">{n}</AppText>
						</View>
					))}
				</View>
			</View>
		</>
	);
}

export function MakerNote({ kit }: { kit: ShelfKit }) {
	if (!kit.note) {
		return null;
	}
	return (
		<View className="gap-1 rounded-card bg-surface p-4">
			<AppText color="muted" variant="overline">
				{`FROM ${makerLine(kit.maker).split(" ·")[0].toUpperCase()}`}
			</AppText>
			<AppText variant="quote">{kit.note}</AppText>
		</View>
	);
}

export function KitPage1({ kit }: { kit: ShelfKit }) {
	return (
		<View className="gap-6 px-4 pt-2">
			<KitTop kit={kit} />
			<View>
				<AppText variant="headline">{`What's inside · ${kit.items.length}`}</AppText>
				<AppText color="muted" variant="footnote">
					Pick what helps. You don't have to do them all, or in order.
				</AppText>
				{kit.items.map((i) => (
					<ItemRow item={i} key={i.key} />
				))}
			</View>
			<MakerNote kit={kit} />
		</View>
	);
}
