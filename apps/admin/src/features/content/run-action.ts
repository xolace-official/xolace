import { ConvexError } from "convex/values";
import { toast } from "sonner";

/**
 * Convex rejects what the UI's gates missed (a stale view, a rule the UI doesn't
 * check), so every store action can fail. Editors run them through this: a toast
 * either way, and `true` only when the write landed, so a draft is kept on failure.
 * What it says may depend on what the action answered.
 */
export async function runAction<T>(
	action: () => Promise<T>,
	success: string | ((result: T) => string)
): Promise<boolean> {
	try {
		const result = await action();
		toast.success(typeof success === "string" ? success : success(result));
		return true;
	} catch (error) {
		toast.error(errorMessage(error));
		return false;
	}
}

/** The text a Convex function threw: `ConvexError("…")` or `ConvexError({ message })`. */
export function errorMessage(error: unknown): string {
	if (error instanceof ConvexError) {
		const data: unknown = error.data;
		if (typeof data === "string") {
			return data;
		}
		if (
			typeof data === "object" &&
			data !== null &&
			"message" in data &&
			typeof data.message === "string"
		) {
			return data.message;
		}
	}
	return error instanceof Error ? error.message : "Something went wrong";
}
