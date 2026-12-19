// PROTOTYPE (#1191) variant A: Xolace drafts the whole kit; you fix it on one page. Throwaway.
import { useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import {
	COPY,
	draftForNeed,
	type MakePath,
	NEEDS,
	type ProtoDraft,
	type ProtoItem,
	seedDraft,
} from "./fixtures";
import { FlagNote } from "./flag-note";
import {
	actionLine,
	Chip,
	Field,
	finishKit,
	KindIcon,
	KitCover,
	pickItemToAdd,
} from "./parts";

function ItemCard({
	item,
	onChange,
	onRemove,
}: {
	item: ProtoItem;
	onChange: (i: ProtoItem) => void;
	onRemove: () => void;
}) {
	const [open, setOpen] = useState(false);
	const muted = useTokenColor("muted");
	return (
		<View className="gap-2 rounded-card bg-surface p-3">
			<PressScale
				className="flex-row items-center gap-3"
				onPress={() => setOpen(!open)}
			>
				<KindIcon item={item} />
				<View className="flex-1">
					<AppText variant="callout" weight="semibold">
						{item.name}
					</AppText>
					<AppText
						color="muted"
						numberOfLines={open ? undefined : 1}
						variant="footnote"
					>
						{item.whenToUse || "When to use it…"}
					</AppText>
					<AppText color="subtle" variant="caption">
						{`${actionLine(item)}${item.drafted ? " · Xolace's words" : ""}`}
					</AppText>
				</View>
				<PressScale
					accessibilityLabel="Remove"
					className="p-1"
					onPress={onRemove}
				>
					<Icon
						color={muted}
						name={{ android: "close", ios: "xmark" }}
						size={14}
					/>
				</PressScale>
			</PressScale>
			{item.flag ? <FlagNote item={item} onChange={onChange} /> : null}
			{open ? (
				<View className="gap-1 border-border border-t pt-2">
					<AppText color="subtle" variant="caption">
						NAME
					</AppText>
					<Field
						onChange={(name) => onChange({ ...item, name })}
						placeholder="Name"
						value={item.name}
					/>
					<AppText color="subtle" variant="caption">
						WHEN TO USE IT
					</AppText>
					<Field
						onChange={(whenToUse) => onChange({ ...item, whenToUse })}
						placeholder="When…"
						value={item.whenToUse}
					/>
					<AppText color="subtle" variant="caption">
						HOW YOU CAN TELL IT WORKED
					</AppText>
					<Field
						onChange={(howToTell) => onChange({ ...item, howToTell })}
						placeholder="You'll know because…"
						value={item.howToTell}
					/>
				</View>
			) : null}
		</View>
	);
}

export function MakeA({ from }: { from: MakePath }) {
	const insets = useSafeAreaInsets();
	const [kit, setKit] = useState<ProtoDraft | null>(
		from === "scratch" ? null : seedDraft(from)
	);
	const [drafting, setDrafting] = useState(false);

	if (!kit) {
		return (
			<View className="flex-1 gap-4 px-5 pt-4">
				<AppText variant="title">What's it for?</AppText>
				<AppText color="muted" variant="callout">
					Pick one. Xolace drafts a kit from what already helps you, and you
					make it yours.
				</AppText>
				{drafting ? (
					<View className="flex-row items-center gap-2 pt-4">
						<ActivityIndicator />
						<AppText color="muted" variant="callout">
							Drafting your kit…
						</AppText>
					</View>
				) : (
					<View className="flex-row flex-wrap gap-2">
						{NEEDS.map((n) => (
							<Chip
								key={n}
								label={n}
								onPress={() => {
									setDrafting(true);
									setTimeout(() => setKit(draftForNeed(n)), 900);
								}}
							/>
						))}
					</View>
				)}
			</View>
		);
	}

	const update = (i: number, item: ProtoItem) =>
		setKit({ ...kit, items: kit.items.map((x, j) => (j === i ? item : x)) });
	const flagged = kit.items.filter((i) => i.flag).length;
	const count = kit.items.length;
	return (
		<View className="flex-1">
			<ScrollView
				contentContainerClassName="gap-4 px-4 pt-2"
				contentContainerStyle={{ paddingBottom: insets.bottom + 160 }}
				keyboardShouldPersistTaps="handled"
			>
				{kit.basedOn ? (
					<AppText
						color="muted"
						variant="footnote"
					>{`Based on ${kit.basedOn}`}</AppText>
				) : null}
				<View className="flex-row items-center gap-3">
					<PressScale onPress={() => setKit({ ...kit, cover: kit.cover + 1 })}>
						<KitCover cover={kit.cover} size={72} />
					</PressScale>
					<View className="flex-1">
						<Field
							big
							onChange={(name) => setKit({ ...kit, name })}
							placeholder="Name your kit"
							value={kit.name}
						/>
					</View>
				</View>
				<View className="rounded-card bg-surface p-3">
					<AppText color="subtle" variant="caption">
						FOR WHEN…
					</AppText>
					<Field
						onChange={(forWhen) => setKit({ ...kit, forWhen })}
						placeholder="For when…"
						value={kit.forWhen}
					/>
				</View>
				<View className="flex-row flex-wrap gap-2">
					{NEEDS.slice(0, 5).map((n) => (
						<Chip
							key={n}
							label={n}
							on={kit.needs.includes(n)}
							onPress={() =>
								setKit({
									...kit,
									needs: kit.needs.includes(n)
										? kit.needs.filter((x) => x !== n)
										: [...kit.needs, n].slice(-3),
								})
							}
						/>
					))}
				</View>
				<AppText variant="headline">{`${count} items · 3 to 8`}</AppText>
				{kit.items.map((item, i) => (
					<ItemCard
						item={item}
						key={item.key}
						onChange={(next) => update(i, next)}
						onRemove={() =>
							setKit({ ...kit, items: kit.items.filter((_, j) => j !== i) })
						}
					/>
				))}
				{count < 8 ? (
					<PressScale
						className="items-center rounded-card border border-border border-dashed p-3"
						onPress={() =>
							pickItemToAdd((it) =>
								setKit({ ...kit, items: [...kit.items, it] })
							)
						}
					>
						<AppText color="accent" variant="callout" weight="semibold">
							Add an item
						</AppText>
					</PressScale>
				) : null}
				<AppText color="subtle" variant="caption">
					{COPY.disclaimer}
				</AppText>
			</ScrollView>
			<View
				className="absolute inset-x-0 bottom-0 gap-2 bg-background px-4 pt-3"
				style={{ paddingBottom: insets.bottom + 72 }}
			>
				{flagged > 0 ? (
					<AppText className="text-center" color="muted" variant="footnote">
						{`${flagged} to look at before you share. Fine to keep for yourself.`}
					</AppText>
				) : null}
				<CtaButton
					disabled={count < 3 || !kit.name}
					label="Save kit"
					onPress={() => finishKit(kit)}
				/>
			</View>
		</View>
	);
}
