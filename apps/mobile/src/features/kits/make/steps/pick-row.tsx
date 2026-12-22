import { useState } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { itemKindLabel } from "@/components/support-kit/support-kit-model";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { MAKE_KIT } from "../copy";
import { KindIcon } from "../item/kind-icon";
import { useMakeKitScreen } from "../make-data";
import type { MakeItem } from "../make-model";

const COPY = MAKE_KIT.item;
const CHECK = { android: "check", ios: "checkmark" } as const;
const OPEN = { android: "expand_less", ios: "chevron.up" } as const;
const SHUT = { android: "expand_more", ios: "chevron.down" } as const;

/**
 * "Your own step", "Reach out: someone…", "Exercise": what the row is. A plain
 * item in the kit they're remixing is someone else's: "Something to do".
 */
const kindLine = (item: MakeItem) =>
	item.kind === "plain" && !item.action && item.from !== "kit"
		? COPY.own
		: itemKindLabel({ ...item, itemKey: item.key });

function Circle({ item, testID }: { item: MakeItem; testID: string }) {
	const { actions } = useMakeKitScreen();
	const ink = useTokenColor("accent-foreground");
	return (
		<PressScale
			accessibilityLabel={
				item.picked ? COPY.takeOut(item.name) : COPY.putIn(item.name)
			}
			accessibilityRole="checkbox"
			accessibilityState={{ checked: item.picked }}
			className="p-2"
			onPress={() => actions.toggleItem(item.key)}
			testID={testID}
		>
			<View
				className={cn(
					"h-7 w-7 items-center justify-center rounded-full border",
					item.picked ? "border-accent bg-accent" : "border-border"
				)}
			>
				{item.picked ? <Icon color={ink} name={CHECK} size={13} /> : null}
			</View>
		</PressScale>
	);
}

/** A field with words reads as text; an empty one asks for them. */
function Detail({
	ask,
	item,
	label,
	words,
}: {
	ask: string;
	item: MakeItem;
	label: string;
	words: string;
}) {
	const { actions } = useMakeKitScreen();
	return (
		<View className="gap-0.5">
			<AppText color="muted" variant="caption">
				{label}
			</AppText>
			{words ? (
				<AppText variant="footnote">{words}</AppText>
			) : (
				<PressScale
					accessibilityRole="button"
					onPress={() => actions.editItem(item.key)}
				>
					<AppText color="accentInk" variant="footnote" weight="semibold">
						{`+ ${ask}`}
					</AppText>
				</PressScale>
			)}
		</View>
	);
}

function Details({ item }: { item: MakeItem }) {
	const { actions } = useMakeKitScreen();
	return (
		<View className="gap-3 pt-3 pb-1 pl-11">
			<Detail
				ask={COPY.addWhenToUse}
				item={item}
				label={COPY.whenToUse.label}
				words={item.whenToUse}
			/>
			{item.steps.length > 0 ? (
				<View className="gap-0.5">
					<AppText color="muted" variant="caption">
						{COPY.steps}
					</AppText>
					{item.steps.map((step, i) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: steps are fixed text in a fixed order.
						<AppText key={i} variant="footnote">{`${i + 1}. ${step}`}</AppText>
					))}
				</View>
			) : null}
			<Detail
				ask={COPY.addHowToTell}
				item={item}
				label={COPY.howToTell.label}
				words={item.howToTell}
			/>
			<Detail
				ask={COPY.addNote}
				item={item}
				label={COPY.note.label}
				words={item.note ?? ""}
			/>
			<PressScale
				accessibilityLabel={`${COPY.edit} ${item.name}`}
				accessibilityRole="button"
				className="self-start rounded-full bg-surface-secondary px-4 py-2"
				onPress={() => actions.editItem(item.key)}
			>
				<AppText variant="footnote" weight="semibold">
					{COPY.edit}
				</AppText>
			</PressScale>
		</View>
	);
}

/** An item to put in the kit: the circle picks it, the row opens its details. */
export function PickRow({ index, item }: { index: number; item: MakeItem }) {
	const [open, setOpen] = useState(false);
	const muted = useTokenColor("muted");
	return (
		<View className={cn("rounded-card px-3 py-2", open && "bg-surface")}>
			<View className="flex-row items-center gap-3">
				<PressScale
					accessibilityHint={open ? COPY.collapse : COPY.expand}
					accessibilityLabel={`${item.name}. ${kindLine(item)}`}
					accessibilityRole="button"
					accessibilityState={{ expanded: open }}
					className="flex-1 flex-row items-center gap-3"
					onPress={() => setOpen(!open)}
					testID={`make-kit-row-${index}`}
				>
					<KindIcon item={item} />
					<View className="flex-1">
						<AppText
							numberOfLines={open ? undefined : 1}
							variant="callout"
							weight="semibold"
						>
							{item.name}
						</AppText>
						<View className="flex-row items-center gap-1">
							<AppText color="muted" numberOfLines={1} variant="caption">
								{kindLine(item)}
							</AppText>
							<Icon color={muted} name={open ? OPEN : SHUT} size={9} />
						</View>
					</View>
				</PressScale>
				<Circle item={item} testID={`make-kit-pick-${index}`} />
			</View>
			{open ? <Details item={item} /> : null}
		</View>
	);
}
