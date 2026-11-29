import { describe, expect, it, vi } from "vitest";
import { CLERK_TEST_CODE } from "./e2e-access";
import {
	type EmailCodeSignIn,
	type EmailCodeSignUp,
	emailCodeSession,
} from "./email-code-session";

const ok = () => Promise.resolve({ error: null });
const fail = (error: unknown) => () => Promise.resolve({ error });
const EMAIL = "agent+clerk_test@example.com";

function fakeSignIn(over: Partial<EmailCodeSignIn["emailCode"]> = {}) {
	const signIn = {
		createdSessionId: null as string | null,
		emailCode: {
			sendCode: vi.fn(ok),
			verifyCode: vi.fn(() => {
				signIn.status = "complete";
				signIn.createdSessionId = "sess_in";
				return ok();
			}),
			...over,
		},
		status: null as string | null,
	};
	return signIn;
}

function fakeSignUp() {
	const signUp = {
		createdSessionId: null as string | null,
		password: vi.fn(() => {
			signUp.status = "missing_requirements";
			return ok();
		}),
		status: null as string | null,
		verifications: {
			sendEmailCode: vi.fn(ok),
			verifyEmailCode: vi.fn(() => {
				signUp.status = "complete";
				signUp.createdSessionId = "sess_up";
				return ok();
			}),
		},
	} satisfies EmailCodeSignUp;
	return signUp;
}

describe("emailCodeSession", () => {
	it("signs an existing test user in with Clerk's fixed code", async () => {
		const signIn = fakeSignIn();
		const signUp = fakeSignUp();
		const newPassword = vi.fn(() => "pw");

		await expect(
			emailCodeSession(EMAIL, { newPassword, signIn, signUp })
		).resolves.toBe("sess_in");
		expect(signIn.emailCode.sendCode).toHaveBeenCalledWith({
			emailAddress: EMAIL,
		});
		expect(signIn.emailCode.verifyCode).toHaveBeenCalledWith({
			code: CLERK_TEST_CODE,
		});
		expect(signUp.password).not.toHaveBeenCalled();
		expect(newPassword).not.toHaveBeenCalled();
	});

	it("signs a new address up, verifying it with the same code", async () => {
		const signIn = fakeSignIn({
			sendCode: vi.fn(
				fail({ errors: [{ code: "form_identifier_not_found" }] })
			),
		});
		const signUp = fakeSignUp();

		await expect(
			emailCodeSession(EMAIL, {
				newPassword: () => "random-once",
				signIn,
				signUp,
			})
		).resolves.toBe("sess_up");
		expect(signUp.password).toHaveBeenCalledWith({
			emailAddress: EMAIL,
			password: "random-once",
		});
		expect(signUp.verifications.verifyEmailCode).toHaveBeenCalledWith({
			code: CLERK_TEST_CODE,
		});
	});

	it("reports any other sign-in error instead of signing up", async () => {
		const signUp = fakeSignUp();
		const signIn = fakeSignIn({
			sendCode: vi.fn(fail(new Error("Too many requests"))),
		});

		await expect(
			emailCodeSession(EMAIL, { newPassword: () => "pw", signIn, signUp })
		).rejects.toThrow("Sending the sign-in code: Too many requests");
		expect(signUp.password).not.toHaveBeenCalled();
	});

	it("fails when Clerk wants more than the code (e.g. a second factor)", async () => {
		const signIn = fakeSignIn({
			verifyCode: vi.fn(() => {
				signIn.status = "needs_second_factor";
				return ok();
			}),
		});

		await expect(
			emailCodeSession(EMAIL, {
				newPassword: () => "pw",
				signIn,
				signUp: fakeSignUp(),
			})
		).rejects.toThrow('Sign-in stopped at "needs_second_factor"');
	});

	it("fails when the sign-up still misses a requirement", async () => {
		const signUp = fakeSignUp();
		signUp.verifications.verifyEmailCode = vi.fn(ok);
		const signIn = fakeSignIn({
			sendCode: vi.fn(fail({ code: "form_identifier_not_found" })),
		});

		await expect(
			emailCodeSession(EMAIL, { newPassword: () => "pw", signIn, signUp })
		).rejects.toThrow('Sign-up stopped at "missing_requirements"');
	});
});
