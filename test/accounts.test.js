// Accounts, platform-free: what makes a username, and how a Better Auth session becomes an Account.

import { test } from "node:test";
import assert from "node:assert/strict";
import { checkUsername, accountFromSession } from "../worker/accounts.js";

test("a username is lowercase letters, digits and hyphens", () => {
	for (const name of ["aaryan", "a", "cat-9", "9", "a-b-c", "x".repeat(39)]) assert.deepEqual(checkUsername(name), { ok: true, username: name }, name);
});

test("anything else is refused with a reason", () => {
	for (const name of ["Aaryan", "a b", "a_b", "a.b", "é", "a/b", "", "x".repeat(40), " cat", "cat\n"]) {
		const result = checkUsername(name);
		assert.equal(result.ok, false, JSON.stringify(name));
		assert.match(result.message, /\S/);
	}
	for (const notText of [undefined, null, 4, {}]) assert.equal(checkUsername(notText).ok, false);
});

test("core is never a username", () => {
	assert.deepEqual(checkUsername("core"), { ok: false, message: "core is reserved" });
	assert.equal(checkUsername("Core").ok, false);
	assert.equal(checkUsername("core2").ok, true);
});

test("a session with a username is that Account", () => {
	const session = { user: { id: "u1", email: "a@b.c", name: "A", username: "aaryan" }, session: { id: "s1" } };
	assert.deepEqual(accountFromSession(session), { id: "u1", username: "aaryan" });
});

test("no session, or no username chosen yet, is no Account", () => {
	assert.equal(accountFromSession(null), null);
	assert.equal(accountFromSession({ user: { id: "u1", email: "a@b.c" }, session: {} }), null);
	assert.equal(accountFromSession({ user: { id: "u1", username: null }, session: {} }), null);
});
