import { useState } from "react";
import { suggestName } from "@/features/intake/name-ideas";
import { IntakeBlank } from "@/features/intake/v2/intake-screen";
import { IntakeV2Flow } from "@/features/intake/v2/intake-v2-flow";
import { FirstLookStep } from "@/features/plus/first-look/first-look-step";
import { useFullContext } from "@/lib/convex/use-full-context";
import { useBackHandler } from "@/lib/use-back-handler";

const stay = () => undefined;

export default function IntakeFlux() {
	const context = useFullContext();
	const [suggested] = useState(suggestName);
	// The steps handle Android's back themselves once they are up.
	useBackHandler(context === undefined, stay);
	if (context === undefined) {
		return <IntakeBlank />;
	}
	return (
		<IntakeV2Flow
			initialName={context.preferences?.displayName || suggested}
			PlusOffer={FirstLookStep}
		/>
	);
}
