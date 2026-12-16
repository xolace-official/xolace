import { parseAsStringLiteral, useQueryStates } from "nuqs";

import { ESCALATION_REVIEWS } from "./labels";

// `/escalations?review=unreviewed`: a filtered view is a link.
const escalationFilterParsers = {
	review: parseAsStringLiteral(ESCALATION_REVIEWS),
};

export function useEscalationFilters() {
	return useQueryStates(escalationFilterParsers, { clearOnDefault: true });
}
