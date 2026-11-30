import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useRecordWidgetOpens } from "./widget-opens";

/** Reports each open from a widget, which earns its achievement (#958). */
export function useWidgetOpens() {
	useRecordWidgetOpens(useMutation(api.widgets.usage.record));
}
