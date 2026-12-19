// PROTOTYPE (#1191) variant B: step by step; you commit each step. Throwaway.
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { type MakePath, type ProtoDraft, seedDraft } from "./fixtures";
import { finishKit, KindIcon } from "./parts";
import { StepPick } from "./step-pick";
import { StepTidy } from "./step-tidy";
import { StepForWhen, StepName } from "./steps-basic";
import { type Picks, usePicks } from "./use-picks";

const STEPS = ["For when", "Pick", "Tidy", "Name"] as const;
/** What Xolace picks once a from-scratch maker says what the kit is for. */
const SCRATCH_PICKS = ["t-walk", "t-call", "t-reset", "x-vent", "x-read"];

export function Progress({ step }: { step: number }) {
	return (
		<View
			accessibilityLabel={`Step ${step + 1} of ${STEPS.length}`}
			accessibilityRole="progressbar"
			className="flex-row gap-1.5 px-4 pt-1 pb-3"
		>
			{STEPS.map((s, i) => (
				<View className="flex-1 gap-1" key={s}>
					<View
						className={cn(
							"h-1 rounded-full",
							i <= step ? "bg-accent" : "bg-surface-secondary"
						)}
					/>
					<AppText
						color={i === step ? "foreground" : "subtle"}
						variant="caption"
					>
						{s}
					</AppText>
				</View>
			))}
		</View>
	);
}

/** Bluesky's starter-pack footer: what's in the kit so far, and what's still needed. */
export function InKit({ picks }: { picks: Picks }) {
	const n = picks.items.length;
	return (
		<View className="flex-row items-center gap-2 pb-2">
			<View className="flex-row">
				{picks.items.slice(0, 6).map((i) => (
					<View
						className="-mr-2 rounded-full border-2 border-background"
						key={i.key}
					>
						<KindIcon item={i} />
					</View>
				))}
			</View>
			<AppText
				className="flex-1 pl-3"
				color={n < 3 ? "emberInk" : "muted"}
				numberOfLines={1}
				variant="footnote"
			>
				{n < 3 ? `Add ${3 - n} more to continue` : `${n} in your kit`}
			</AppText>
		</View>
	);
}

export function MakeB({ from }: { from: MakePath }) {
	const insets = useSafeAreaInsets();
	const [kit, setKit] = useState<Omit<ProtoDraft, "items">>(seedDraft(from));
	const picks = usePicks(from);
	const [step, setStep] = useState(0);
	const flagsLeft = picks.items.some((i) => i.flag);
	const canNext = [
		kit.forWhen.length > 0 && kit.needs.length > 0,
		picks.items.length >= 3,
		true,
		kit.name.length > 0,
	][step];
	const next = () => {
		if (step === 3) {
			finishKit({ ...kit, items: picks.items });
			return;
		}
		if (step === 0 && from === "scratch" && picks.items.length === 0) {
			picks.pickKeys(SCRATCH_PICKS);
			setKit({ ...kit, name: kit.name || `${kit.needs[0]} kit` });
		}
		setStep(step + 1);
	};

	return (
		<View className="flex-1">
			<Progress step={step} />
			<ScrollView
				contentContainerClassName="gap-4 px-5"
				contentContainerStyle={{ paddingBottom: insets.bottom + 200 }}
				key={`step-${step}`}
				keyboardShouldPersistTaps="handled"
			>
				{step === 0 ? <StepForWhen kit={kit} onChange={setKit} /> : null}
				{step === 1 ? (
					<StepPick from={from} picks={picks} prepicked={from === "scratch"} />
				) : null}
				{step === 2 ? <StepTidy picks={picks} /> : null}
				{step === 3 ? <StepName kit={kit} onChange={setKit} /> : null}
			</ScrollView>
			<View
				className="absolute inset-x-0 bottom-0 rounded-t-hero border-border border-t bg-background px-4 pt-3"
				style={{ paddingBottom: insets.bottom + 72 }}
			>
				{step > 0 ? <InKit picks={picks} /> : null}
				<View className="flex-row items-center gap-3">
					{step > 0 ? (
						<PressScale className="px-3" onPress={() => setStep(step - 1)}>
							<AppText color="muted" variant="callout">
								Back
							</AppText>
						</PressScale>
					) : null}
					<View className="flex-1">
						<CtaButton
							disabled={!canNext}
							label={
								step === 3
									? "Save kit"
									: step === 2 && flagsLeft
										? "Skip for now"
										: "Next"
							}
							onPress={next}
						/>
					</View>
				</View>
			</View>
		</View>
	);
}
