import type { ReactNode } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Card } from "@/components/shared/card";
import { CareRow } from "@/components/shared/care-row";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon, type IconName } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";
import { useThreadScreen } from "../thread-data";
import type { CardRow, CrisisLine } from "./card-row";

const LIFEBUOY: IconName = { android: "support", ios: "lifepreserver" };

export function PrivateCard({ row }: { row: CardRow }) {
	return row.kind === "crisis_resources" ? (
		<CrisisResources lines={row.lines} />
	) : (
		<CrisisGuide />
	);
}

/** Beside what they wrote: people to call or text now, and the help screen for everyone else. */
function CrisisResources({ lines }: { lines: CrisisLine[] }) {
	const { actions } = useThreadScreen();
	const { body, title } = COPY.card.resources;
	return (
		<Frame care testID="card-crisis-resources" title={title}>
			<AppText variant="callout">{body}</AppText>
			{lines.map((line) => (
				<Line key={`${line.title} ${line.sub}`} line={line} />
			))}
			<GlassButton
				className="h-11 items-center justify-center px-5"
				onPress={actions.openHelp}
				testID="card-get-help"
			>
				<AppText color="background" variant="callout" weight="semibold">
					{COPY.help}
				</AppText>
			</GlassButton>
		</Frame>
	);
}

/** With no number to open, it still says what to do. */
function Line({ line: { reach, sub, title } }: { line: CrisisLine }) {
	const { actions } = useThreadScreen();
	return reach ? (
		<CareRow
			action={COPY.card.resources.reach[reach.how]}
			glyph={reach.how}
			onPress={() => actions.reach(reach)}
			sub={sub}
			title={title}
		/>
	) : (
		<Card className="gap-0.5 px-4 py-3" flat radius={22}>
			<AppText variant="subhead" weight="semibold">
				{title}
			</AppText>
			<AppText color="muted" variant="footnote">
				{sub}
			</AppText>
		</Card>
	);
}

/** For a Xolacer: how to respond. It never says what the seeker was shown. */
function CrisisGuide() {
	const { steps, title } = COPY.card.guide;
	return (
		<Frame testID="card-crisis-guide" title={title}>
			{steps.map((step) => (
				<AppText key={step} variant="callout">
					{step}
				</AppText>
			))}
		</Frame>
	);
}

function Frame({
	care = false,
	children,
	testID,
	title,
}: {
	care?: boolean;
	children: ReactNode;
	testID: string;
	title: string;
}) {
	const color = useTokenColor(care ? "danger-ink" : "accent-ink");
	return (
		<View
			className={cn(
				"mx-gutter mt-3 mb-2 gap-2.5 rounded-card border p-4",
				care
					? "border-danger/25 bg-danger-wash"
					: "border-separator bg-accent-wash"
			)}
			testID={testID}
		>
			<View className="flex-row items-center gap-2">
				<Icon color={color} name={LIFEBUOY} size={16} />
				<AppText
					accessibilityRole="header"
					className="flex-1"
					color={care ? "dangerInk" : "accentInk"}
					variant="subhead"
					weight="semibold"
				>
					{title}
				</AppText>
			</View>
			{children}
			<AppText color="muted" variant="caption">
				{COPY.card.private}
			</AppText>
		</View>
	);
}
