// PROTOTYPE (#1191): the "tidy the words" step, shared by B and D. Throwaway.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { PressScale } from "@/components/shared/press-scale";
import type { ProtoItem } from "./fixtures";
import { applyFlag, KindIcon } from "./parts";
import type { Picks } from "./use-picks";

function Done({ items }: { items: ProtoItem[] }) {
	return (
		<View className="gap-3">
			<AppText color="muted" variant="callout">
				All tidy. Every item makes sense to someone who isn't you.
			</AppText>
			{items
				.filter((i) => i.keptMine)
				.map((i) => (
					<AppText color="subtle" key={i.key} variant="footnote">
						{`You kept your words on \u201c${i.name}\u201d. Fine for you; Xolace will ask again before the shelf.`}
					</AppText>
				))}
		</View>
	);
}

export function StepTidy({ picks }: { picks: Picks }) {
	const toTidy = picks.items.filter((i) => i.flag);
	const [current] = toTidy;
	return (
		<>
			<AppText variant="title">Tidy the words</AppText>
			<AppText color="muted" variant="callout">
				So it makes sense to someone who isn't you. Skip this if the kit is just
				for you.
			</AppText>
			{current?.flag ? (
				<View className="gap-3 rounded-card bg-surface p-4">
					<View className="flex-row items-center gap-3">
						<KindIcon item={current} />
						<AppText className="flex-1" variant="headline">
							{current.name}
						</AppText>
						<AppText color="subtle" variant="caption">
							{toTidy.length === 1 ? "Last one" : `${toTidy.length} left`}
						</AppText>
					</View>
					<AppText color="muted" variant="callout">
						{current.flag.reason}
					</AppText>
					<View className="gap-1 rounded-row bg-surface-secondary p-3">
						<AppText color="subtle" variant="caption">
							YOURS
						</AppText>
						<AppText variant="callout">
							{current.flag.field === "name" ? current.name : current.whenToUse}
						</AppText>
					</View>
					<View className="gap-1 rounded-row bg-accent-wash p-3">
						<AppText color="accentInk" variant="caption">
							XOLACE SUGGESTS
						</AppText>
						<AppText variant="callout">{current.flag.suggestion}</AppText>
						{current.flag.why === "names-someone" ? (
							<AppText color="accentInk" variant="caption">
								Becomes a reach out: each person picks their own someone.
							</AppText>
						) : null}
					</View>
					<View className="flex-row items-center gap-4">
						<GlassButton
							className="px-4 py-2.5"
							fill="accent"
							onPress={() => picks.update(applyFlag(current))}
						>
							<AppText
								color="accentForeground"
								variant="callout"
								weight="semibold"
							>
								Use Xolace's
							</AppText>
						</GlassButton>
						<PressScale
							onPress={() =>
								picks.update({ ...current, flag: undefined, keptMine: true })
							}
						>
							<AppText color="muted" variant="callout">
								Keep mine
							</AppText>
						</PressScale>
					</View>
				</View>
			) : (
				<Done items={picks.items} />
			)}
		</>
	);
}
