import { expect, it } from "vitest";
import { logOutBody } from "./account-model";

it("says what a sign-out deletes, when messages haven't sent", () => {
	expect(logOutBody(0)).toBe(
		"Everything stays in your account. Reminders stop on this phone until you sign back in."
	);
	expect(logOutBody(1)).toBe(
		"1 message hasn't sent yet. Signing out deletes it. Reminders stop on this phone until you sign back in."
	);
	expect(logOutBody(2)).toBe(
		"2 messages haven't sent yet. Signing out deletes them. Reminders stop on this phone until you sign back in."
	);
});
