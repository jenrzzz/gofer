// Logins: the judgement of a page, and what a check remembers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { judge, LoginError, Logins, LOGIN_PATH } from "../lib/logins.js";

const nyt = { name: "nytimes", url: "https://myaccount.nytimes.com/seg/", signed_in: ["Log out"], signed_out_paths: [] };

test("a page with the signed-in words is signed in; without them, or on a login path, signed out", () => {
  assert.equal(judge(nyt, { url: "https://myaccount.nytimes.com/seg/", text: "Account · LOG OUT" }).status, "signed_in");
  assert.equal(judge(nyt, { url: "https://myaccount.nytimes.com/seg/", text: "Subscribe for $1/week" }).status, "signed_out");
  const redirected = judge(nyt, { url: "https://myaccount.nytimes.com/auth/enter-email?redirect_uri=x", text: "Log out of other devices" });
  assert.equal(redirected.status, "signed_out"); // the path wins over stray words
  assert.match(redirected.detail, /\/auth\/enter-email/);
  const own = { ...nyt, signed_out_paths: ["/paywall"] };
  assert.equal(judge(own, { url: "https://www.nytimes.com/paywall/offer", text: "Log out" }).status, "signed_out");
});

test("login paths, and words that only look like them", () => {
  for (const path of ["/login", "/log-in", "/signin", "/sign-in/", "/auth/enter-email", "/ap/signin", "/account/login.html", "/sso"]) {
    assert.ok(LOGIN_PATH.test(path), path);
  }
  for (const path of ["/author/jane", "/oauthors", "/blog/logins-explained-badly", "/", "/your-orders"]) {
    assert.ok(!LOGIN_PATH.test(path), path);
  }
});

test("a check remembers the status, since when, and the one before; an error leaves the status", () => {
  const logins = new Logins(join(mkdtempSync(join(tmpdir(), "gofer-logins-")), "logins.json"));
  logins.add("nytimes", { url: nyt.url, signed_in: ["Log out"] });
  assert.equal(statSync(logins.path).mode & 0o777, 0o600);

  const t = (minutes) => new Date(Date.UTC(2026, 11, 15, 12, minutes));
  let r = logins.record("nytimes", { status: "signed_in", detail: "ok" }, t(0));
  assert.deepEqual([r.status, r.previous, r.since, r.changed], ["signed_in", null, t(0).toISOString(), true]);
  r = logins.record("nytimes", { status: "signed_in", detail: "ok" }, t(1));
  assert.deepEqual([r.status, r.since, r.changed], ["signed_in", t(0).toISOString(), false]);
  r = logins.record("nytimes", { error: "could not open: timeout" }, t(2));
  assert.deepEqual([r.status, r.error, r.changed, r.checked_at], ["signed_in", "could not open: timeout", false, t(2).toISOString()]);
  r = logins.record("nytimes", { status: "signed_out", detail: "the page sent us to /auth" }, t(3));
  assert.deepEqual([r.status, r.previous, r.since, r.changed, r.error], ["signed_out", "signed_in", t(3).toISOString(), true, null]);

  logins.add("nytimes", { url: nyt.url, signed_in: ["Log out", "Your account"] }); // re-adding keeps the history
  assert.equal(logins.find("nytimes").state.status, "signed_out");
});

test("a login needs a name, an http URL, and words", () => {
  const logins = new Logins(join(mkdtempSync(join(tmpdir(), "gofer-logins-")), "logins.json"));
  assert.throws(() => logins.add("NYT", { url: nyt.url, signed_in: ["x"] }), LoginError);
  assert.throws(() => logins.add("nyt", { url: "ftp://x", signed_in: ["x"] }), LoginError);
  assert.throws(() => logins.add("nyt", { url: nyt.url, signed_in: [" "] }), LoginError);
  assert.throws(() => logins.add("nyt", { url: nyt.url, signed_in: ["x"], signed_out_paths: ["login"] }), LoginError);
  assert.throws(() => logins.remove("nyt"), LoginError);
});
