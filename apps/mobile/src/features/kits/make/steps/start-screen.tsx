import { AppText } from "@/components/shared/app-text";
import { CtaButton } from "@/components/shared/cta-button";
import { KeyboardForm } from "@/lib/keyboard/keyboard-form";
import { MAKE_KIT } from "../copy";
import { type MakeKitState, useMakeKitScreen } from "../make-data";
import { stepReady } from "../make-model";
import { WhenStep } from "./when-step";

/** From scratch (#1239): when it's for, then Xolace picks what fits. */
export function StartScreen({
	starting,
}: {
	starting: Extract<MakeKitState, { phase: "starting" }>;
}) {
	const { actions } = useMakeKitScreen();
	const { kit, needs } = starting;
	return (
		<KeyboardForm
			contentClassName="gap-5 px-gutter pt-4 pb-10"
			footer={
				<>
					<AppText center color="muted" variant="footnote">
						{MAKE_KIT.start.line}
					</AppText>
					<CtaButton
						disabled={!stepReady(kit, "when")}
						label={MAKE_KIT.start.next}
						onPress={actions.askForPicks}
					/>
				</>
			}
			footerClassName="gap-3 border-separator border-t"
			testID="make-kit-start"
		>
			<WhenStep kit={kit} needs={needs} />
		</KeyboardForm>
	);
}
