import { useState } from "react";
import { ReportProvider } from "../report/report-data";
import type { ReportStep } from "../report/report-model";
import { ReportScreen } from "../report/report-screen";

/** The report sheet on fixtures: the steps work, nothing is sent. */
export function FixtureReport() {
	const [step, setStep] = useState<ReportStep>("what");
	const again = () => setStep("what");
	return (
		<ReportProvider
			value={{
				actions: {
					back: again,
					close: again,
					hide: again,
					pick: ({ sends }) =>
						setStep(sends === "ask_what_hurts" ? "hurt" : "sent"),
				},
				state: { busy: false, step },
			}}
		>
			<ReportScreen />
		</ReportProvider>
	);
}
