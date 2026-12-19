// PROTOTYPE (#1191) variant D: A's draft, B's steps. Xolace drafts the whole kit; the
// overview shows it as four step cards. Open any card, walk them in order, or just save.
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { PressScale } from "@/components/shared/press-scale";
import { type MakePath, type ProtoDraft, seedDraft } from "./fixtures";
import { InKit, Progress } from "./make-b";
import { finishKit } from "./parts";
import { StepCards } from "./step-cards";
import { StepPick } from "./step-pick";
import { StepTidy } from "./step-tidy";
import { StepForWhen, StepName } from "./steps-basic";
import { usePicks } from "./use-picks";

const SCRATCH_PICKS = ["t-walk", "t-call", "t-reset", "x-vent", "x-read"];

export function MakeD({ from }: { from: MakePath }) {
	const insets = useSafeAreaInsets();
	const [kit, setKit] = useState<Omit<ProtoDraft, "items">>(seedDraft(from));
	const picks = usePicks(from);
	// null is the overview. From scratch there's nothing to draft yet, so it opens on step 1.
	const [step, setStep] = useState<number | null>(
		from === "scratch" ? 0 : null
	);
	const [walking, setWalking] = useState(from === "scratch");
	const valid = kit.name.length > 0 && picks.items.length >= 3;
	const save = () => finishKit({ ...kit, items: picks.items });
	const next = () => {
		if (step === 0 && from === "scratch" && picks.items.length === 0) {
			picks.pickKeys(SCRATCH_PICKS);
			setKit({ ...kit, name: kit.name || `${kit.needs[0]} kit` });
			setWalking(false);
			setStep(null);
			return;
		}
		setStep(step === 3 || step === null ? null : step + 1);
		if (step === 3) {
			setWalking(false);
		}
	};

	if (step === null) {
		return (
			<View className="flex-1">
				<ScrollView
					contentContainerClassName="gap-3 px-5"
					contentContainerStyle={{ paddingBottom: insets.bottom + 200 }}
				>
					<StepCards kit={kit} onOpen={setStep} picks={picks} />
				</ScrollView>
				<View
					className="absolute inset-x-0 bottom-0 items-center gap-3 bg-background px-4 pt-3"
					style={{ paddingBottom: insets.bottom + 72 }}
				>
					<View className="w-full">
						<CtaButton disabled={!valid} label="Save kit" onPress={save} />
					</View>
					<PressScale
						onPress={() => {
							setWalking(true);
							setStep(0);
						}}
					>
						<AppText color="accent" variant="callout">
							Walk me through it
						</AppText>
					</PressScale>
				</View>
			</View>
		);
	}

	return (
		<View className="flex-1">
			{walking ? <Progress step={step} /> : null}
			<ScrollView
				contentContainerClassName="gap-4 px-5"
				contentContainerStyle={{ paddingBottom: insets.bottom + 200 }}
				key={`step-${step}`}
				keyboardShouldPersistTaps="handled"
			>
				{step === 0 ? <StepForWhen kit={kit} onChange={setKit} /> : null}
				{step === 1 ? <StepPick from={from} picks={picks} /> : null}
				{step === 2 ? <StepTidy picks={picks} /> : null}
				{step === 3 ? <StepName kit={kit} onChange={setKit} /> : null}
			</ScrollView>
			<View
				className="absolute inset-x-0 bottom-0 rounded-t-hero border-border border-t bg-background px-4 pt-3"
				style={{ paddingBottom: insets.bottom + 72 }}
			>
				{step > 0 ? <InKit picks={picks} /> : null}
				<View className="flex-row items-center gap-3">
					{walking && valid ? (
						<PressScale className="px-2" onPress={save}>
							<AppText color="accent" variant="callout">
								Looks good, save
							</AppText>
						</PressScale>
					) : null}
					<View className="flex-1">
						<CtaButton
							disabled={
								step === 0
									? kit.needs.length === 0
									: step === 1 && picks.items.length < 3
							}
							label={walking ? "Next" : "Done"}
							onPress={walking ? next : () => setStep(null)}
						/>
					</View>
				</View>
			</View>
		</View>
	);
}
