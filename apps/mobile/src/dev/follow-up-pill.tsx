import type { ReactNode } from "react";
import { pillLabelOf } from "@/features/coming-back/coming-back-model";
import { ReturnPill } from "@/features/coming-back/pill/return-pill";
import { ReturnPillProvider } from "@/features/coming-back/return-pill-data";

/** Today's pill with a check-in waiting, as its route draws it. */
export const followUpPill = (fallback: ReactNode) => (
	<ReturnPillProvider
		value={{
			actions: { open: () => undefined },
			state: {
				ck: true,
				closeKey: 0,
				label: pillLabelOf({ ck: true, pm: false }, "Tuesday"),
				pm: false,
				reduced: false,
			},
		}}
	>
		<ReturnPill fallback={fallback} />
	</ReturnPillProvider>
);
