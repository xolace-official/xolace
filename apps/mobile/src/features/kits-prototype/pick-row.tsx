// PROTOTYPE (#1191): a pickable item row for B and D. The circle picks; the row opens the
// item's details (when to use it, steps, how you can tell it worked). Throwaway.
import { useState } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import type { ProtoItem } from "./fixtures";
import { FlagNote } from "./flag-note";
import { actionLine, Field, KindIcon } from "./parts";

function Check({ on, onPress }: { on: boolean; onPress: () => void }) {
	const ink = useTokenColor("accent-foreground");
	return (
		<PressScale
			accessibilityLabel={on ? "Take out" : "Put in"}
			className="p-1"
			onPress={onPress}
		>
			<View
				className={cn(
					"h-7 w-7 items-center justify-center rounded-full border",
					on ? "border-accent bg-accent" : "border-border"
				)}
			>
				{on ? (
					<Icon
						color={ink}
						name={{ android: "check", ios: "checkmark" }}
						size={13}
						weight="bold"
					/>
				) : null}
			</View>
		</PressScale>
	);
}

function Label({ children }: { children: string }) {
	return (
		<AppText className="pt-2" color="subtle" variant="caption">
			{children}
		</AppText>
	);
}

export function PickRow({
	item,
	picked,
	onToggle,
	onChange,
	showFlag,
}: {
	item: ProtoItem;
	picked: boolean;
	onToggle: () => void;
	onChange: (i: ProtoItem) => void;
	showFlag?: boolean;
}) {
	const [open, setOpen] = useState(false);
	const muted = useTokenColor("muted");
	return (
		<View
			className={cn(
				"rounded-card px-3 py-2.5",
				open || (showFlag && item.flag) ? "bg-surface" : ""
			)}
		>
			<View className="flex-row items-center gap-3">
				<PressScale
					className="flex-1 flex-row items-center gap-3"
					onPress={() => setOpen(!open)}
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
						<AppText
							color="muted"
							numberOfLines={open ? undefined : 1}
							variant="footnote"
						>
							{item.whenToUse || "When to use it…"}
						</AppText>
						<View className="flex-row items-center gap-1">
							<AppText color="subtle" variant="caption">
								{actionLine(item)}
							</AppText>
							<Icon
								color={muted}
								name={
									open
										? { android: "expand_less", ios: "chevron.up" }
										: { android: "expand_more", ios: "chevron.down" }
								}
								size={9}
							/>
						</View>
					</View>
				</PressScale>
				<Check on={picked} onPress={onToggle} />
			</View>
			{showFlag && item.flag ? (
				<View className="pt-2">
					<FlagNote item={item} onChange={onChange} />
				</View>
			) : null}
			{open ? (
				<View className="mt-2 border-border border-t pl-12">
					{item.kind === "plain" ? (
						<>
							<Label>WHAT TO DO</Label>
							<Field
								onChange={(name) => onChange({ ...item, name })}
								placeholder="Do this…"
								value={item.name}
							/>
						</>
					) : null}
					<Label>WHEN TO USE IT</Label>
					<Field
						onChange={(whenToUse) => onChange({ ...item, whenToUse })}
						placeholder="When…"
						value={item.whenToUse}
					/>
					{item.steps.length > 0 ? (
						<>
							<Label>STEPS</Label>
							{item.steps.map((s, i) => (
								<AppText key={s} variant="footnote">{`${i + 1}. ${s}`}</AppText>
							))}
						</>
					) : null}
					<Label>HOW YOU CAN TELL IT WORKED</Label>
					<Field
						onChange={(howToTell) => onChange({ ...item, howToTell })}
						placeholder="You'll know because…"
						value={item.howToTell}
					/>
					{item.note ? (
						<>
							<Label>MAKER'S NOTE</Label>
							<AppText italic variant="footnote">
								{item.note}
							</AppText>
						</>
					) : null}
				</View>
			) : null}
		</View>
	);
}
