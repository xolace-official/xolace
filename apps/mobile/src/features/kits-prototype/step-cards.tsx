// PROTOTYPE (#1191) variant D's overview: the draft as four step cards. Throwaway.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useTokenColor } from "@/lib/use-token-color";
import type { ProtoDraft } from "./fixtures";
import { KindIcon, KitCover } from "./parts";
import type { Picks } from "./use-picks";

function Card({
	label,
	onPress,
	children,
	status,
}: {
	label: string;
	onPress: () => void;
	children: React.ReactNode;
	status?: { text: string; warn?: boolean };
}) {
	const muted = useTokenColor("muted");
	return (
		<PressScale className="gap-2 rounded-card bg-surface p-4" onPress={onPress}>
			<View className="flex-row items-center gap-2">
				<AppText className="flex-1" color="subtle" variant="overline">
					{label}
				</AppText>
				{status ? (
					<View
						className={
							status.warn
								? "rounded-full bg-ember-wash px-2 py-0.5"
								: "rounded-full px-2 py-0.5"
						}
					>
						<AppText
							color={status.warn ? "emberInk" : "muted"}
							variant="caption"
							weight="semibold"
						>
							{status.text}
						</AppText>
					</View>
				) : null}
				<Icon
					color={muted}
					name={{ android: "chevron_right", ios: "chevron.right" }}
					size={11}
				/>
			</View>
			{children}
		</PressScale>
	);
}

export function StepCards({
	kit,
	picks,
	onOpen,
}: {
	kit: Omit<ProtoDraft, "items">;
	picks: Picks;
	onOpen: (step: number) => void;
}) {
	const flags = picks.items.filter((i) => i.flag).length;
	const kept = picks.items.filter((i) => i.keptMine).length;
	return (
		<>
			<View className="items-center gap-2 pt-2 pb-1">
				<KitCover cover={kit.cover} size={72} />
				<AppText className="text-center" variant="title">
					{kit.name || "Your kit"}
				</AppText>
				<AppText className="text-center" color="muted" variant="footnote">
					{kit.basedOn
						? `From ${kit.basedOn}. Change anything, or save it as it is.`
						: "Xolace drafted this from what keeps helping you. Change anything, or save it as it is."}
				</AppText>
			</View>
			<Card label="1 · FOR WHEN" onPress={() => onOpen(0)}>
				<AppText variant="callout">{kit.forWhen || "When is it for?"}</AppText>
				<AppText color="muted" variant="footnote">
					{kit.needs.join(" · ")}
				</AppText>
			</Card>
			<Card
				label="2 · WHAT'S IN IT"
				onPress={() => onOpen(1)}
				status={{
					text: `${picks.items.length} items`,
					warn: picks.items.length < 3,
				}}
			>
				{picks.items.map((i) => (
					<View className="flex-row items-center gap-3" key={i.key}>
						<KindIcon item={i} />
						<AppText className="flex-1" numberOfLines={1} variant="callout">
							{i.name}
						</AppText>
					</View>
				))}
			</Card>
			<Card
				label="3 · THE WORDS"
				onPress={() => onOpen(2)}
				status={
					flags > 0
						? { text: `${flags} to look at`, warn: true }
						: { text: "All tidy" }
				}
			>
				<AppText color="muted" variant="footnote">
					{flags > 0
						? "Before you share: a couple of items mention things only you know."
						: kept > 0
							? `You kept your own words on ${kept}. Fine for a kit just for you.`
							: "Every item makes sense to someone who isn't you."}
				</AppText>
			</Card>
			<Card label="4 · NAME AND COVER" onPress={() => onOpen(3)}>
				<View className="flex-row items-center gap-3">
					<KitCover cover={kit.cover} size={32} />
					<AppText variant="callout">{kit.name || "Name your kit"}</AppText>
				</View>
			</Card>
		</>
	);
}
