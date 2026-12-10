import { parseAsStringLiteral, useQueryStates } from "nuqs";

import { FEEDBACK_KINDS, FEEDBACK_STATUSES } from "./labels";

// `/feedback?kind=concern&status=new`: a filtered view is a link.
const feedbackFilterParsers = {
	kind: parseAsStringLiteral(FEEDBACK_KINDS),
	status: parseAsStringLiteral(FEEDBACK_STATUSES),
};

export function useFeedbackFilters() {
	return useQueryStates(feedbackFilterParsers, { clearOnDefault: true });
}
