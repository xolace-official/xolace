import type { ReactNode } from "react";
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Card } from "@/components/shared/card";
import { CareRow } from "@/components/shared/care-row";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY, type Tip } from "../../copy";
import { useThreadScreen } from "../thread-data";
import type { CardRow, CrisisLine } from "./card-row";

const LIFEBUOY: IconName = { android: "support", ios: "lifepreserver" };
const FLAG: IconName = { android: "flag", ios: "flag" };
const NOTICE: IconName = { android: "error", ios: "exclamationmark.circle" };
const SHIELD: IconName = { android: "verified_user", ios: "checkmark.shield" };

/** Who can't see it, said under every card. */
interface Whom {
	otherName: string;
}

export function PrivateCard({
	otherName,
	row,
}: Whom & {
	row: CardRow;
}) {
	switch (row.kind) {
		case "crisis_resources":
			return <CrisisResources lines={row.lines} otherName={otherName} />;
		case "safety_tips":
			return (
				<Steps
					icon={SHIELD}
					otherName={otherName}
					steps={COPY.card.tips.steps(otherName)}
					testID="card-safety-tips"
					title={COPY.card.tips.title}
				/>
			);
		case "report_outcome":
			return <ReportOutcome {...row} otherName={otherName} />;
		case "warning":
			return <Warning canGoOn={row.canGoOn} otherName={otherName} />;
		default:
			// For a Xolacer: how to respond. It never says what the seeker was shown.
			return (
				<Steps
					{...COPY.card.guide}
					otherName={otherName}
					testID="card-crisis-guide"
				/>
			);
	}
}

/** Beside what they wrote: people to call or text now, and the help screen for everyone else. */
function CrisisResources({ lines, otherName }: Whom & { lines: CrisisLine[] }) {
	const { actions } = useThreadScreen();
	const { body, title } = COPY.card.resources;
	return (
		<Frame
			care
			otherName={otherName}
			testID="card-crisis-resources"
			title={title}
		>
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

function ReportOutcome({
	canGoOn,
	otherName,
	outcome,
}: Whom & Extract<CardRow, { kind: "report_outcome" }>) {
	const { steps, title } = COPY.card.outcome[outcome];
	return (
		<Steps
			icon={FLAG}
			otherName={otherName}
			steps={
				canGoOn && outcome !== "worry"
					? [...steps, COPY.card.outcomeGoesOn]
					: steps
			}
			testID="card-report-outcome"
			title={title}
		/>
	);
}

function Warning({ canGoOn, otherName }: Whom & { canGoOn: boolean }) {
	const { actions } = useThreadScreen();
	const { body, goOn, title } = COPY.card.warning;
	return (
		<Steps
			icon={NOTICE}
			otherName={otherName}
			steps={canGoOn ? [body, goOn] : [body]}
			testID="card-warning"
			title={title}
		>
			<PressScale
				accessibilityRole="link"
				className="self-start"
				hitSlop={12}
				onPress={actions.openPolicy}
				testID="card-policy"
			>
				<AppText color="accentInk" variant="callout" weight="semibold">
					{COPY.intro.policy.link}
				</AppText>
			</PressScale>
		</Steps>
	);
}

function Steps({
	children,
	steps,
	...frame
}: Whom & {
	/** Under them. */
	children?: ReactNode;
	icon?: IconName;
	steps: readonly Tip[];
	testID: string;
	title: string;
}) {
	return (
		<Frame {...frame}>
			{steps.map(({ spoken, text }) => (
				<AppText accessibilityLabel={spoken} key={text} variant="callout">
					{text}
				</AppText>
			))}
			{children}
		</Frame>
	);
}

function Frame({
	care = false,
	children,
	icon = LIFEBUOY,
	otherName,
	testID,
	title,
}: Whom & {
	care?: boolean;
	children: ReactNode;
	icon?: IconName;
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
				<Icon color={color} name={icon} size={16} />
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
				{COPY.card.private(otherName)}
			</AppText>
		</View>
	);
}
