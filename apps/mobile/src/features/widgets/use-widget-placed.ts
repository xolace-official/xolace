import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { isAnyWidgetPlaced } from "@/modules/widget-info";
import { useRecordWidgetPlaced } from "./widget-placed";

/** Reports a placed widget once, which earns its achievement (#959). */
export function useWidgetPlaced() {
	useRecordWidgetPlaced(
		useMutation(api.widgets.usage.record),
		isAnyWidgetPlaced
	);
}
