// The sites this profile is logged into, and whether it still is. A login
// is a name, a page that only a signed-in visitor sees properly (an account
// page, usually), and the words on it that say so ("Signed in as Alex",
// "Log out"). A check loads the page in the profile and judges it:
//
//   signed_out   the page sent us to a login path (/login, /signin, /auth,
//                or the login's own signed_out_paths), or none of its
//                signed-in words were on the page
//   signed_in    one of them was
//
// and a page that would not load is an `error`, which leaves the status as
// it was. Each login remembers its last status, since when, and the one
// before, so whoever asks can tell a change from the same news again.
//
// The file lives beside keys.json (mode 600) and is reread when it changes,
// so `bin/gofer login ...` takes effect on a running server. The signed-in
// words can be a person's name; they never leave this file.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export class LoginError extends Error {}

// A path that is a login page, wherever the site keeps it.
export const LOGIN_PATH = /(^|[/._-])(log-?in|sign-?in|signin|auth|sso)([/._?-]|$)/i;

export function judge(login, { url, text }) {
  let path = "";
  try {
    path = new URL(url).pathname;
  } catch {
    path = "";
  }
  const own = login.signed_out_paths ?? [];
  if (own.some((prefix) => path.startsWith(prefix)) || LOGIN_PATH.test(path)) {
    return { status: "signed_out", detail: `the page sent us to ${path}` };
  }
  const page = String(text ?? "").toLowerCase();
  const found = login.signed_in.find((words) => page.includes(words.toLowerCase()));
  if (found) return { status: "signed_in", detail: "the signed-in words were on the page" };
  return { status: "signed_out", detail: "none of the signed-in words were on the page" };
}

export class Logins {
  constructor(path) {
    this.path = path;
    this.loadedAt = null;
    this.rows = [];
  }

  all() {
    return this.load();
  }

  find(name) {
    return this.load().find((row) => row.name === name) ?? null;
  }

  add(name, { url, signed_in, signed_out_paths = [] }) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new LoginError(`a login name is lowercase letters, digits and dashes: ${name}`);
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      throw new LoginError(`not a URL: ${url}`);
    }
    if (!["http:", "https:"].includes(parsed.protocol)) throw new LoginError(`only http and https: ${url}`);
    signed_in = (signed_in ?? []).map((words) => String(words).trim()).filter(Boolean);
    if (signed_in.length === 0) throw new LoginError("a login needs --signed-in: words only a signed-in visitor sees on that page");
    for (const prefix of signed_out_paths) {
      if (!prefix.startsWith("/")) throw new LoginError(`a signed-out path starts with /: ${prefix}`);
    }
    const before = this.find(name);
    const rows = this.load().filter((row) => row.name !== name);
    rows.push({ name, url: parsed.href, signed_in, signed_out_paths, added_at: new Date().toISOString(), state: before?.state ?? null });
    this.save(rows);
  }

  remove(name) {
    const rows = this.load();
    const kept = rows.filter((row) => row.name !== name);
    if (kept.length === rows.length) throw new LoginError(`no login named ${name}`);
    this.save(kept);
  }

  // Keep a check's outcome. `status` moves only on a judgement; an error is
  // noted and the status stands. `changed` says whether this check moved it.
  record(name, { status = null, detail = null, error = null }, now = new Date()) {
    const rows = this.load().map((row) => ({ ...row }));
    const row = rows.find((candidate) => candidate.name === name);
    if (!row) throw new LoginError(`no login named ${name}`);
    const before = row.state ?? {};
    const at = now.toISOString();
    let changed = false;
    if (error) {
      row.state = { ...before, status: before.status ?? null, checked_at: at, error };
    } else {
      changed = before.status !== status;
      row.state = {
        status,
        detail,
        since: changed ? at : before.since,
        previous: changed ? before.status ?? null : before.previous ?? null,
        checked_at: at,
        error: null
      };
    }
    this.save(rows);
    return { ...view(row), changed };
  }

  load() {
    let mtime = null;
    try {
      mtime = statSync(this.path).mtimeMs;
    } catch {
      this.rows = [];
      this.loadedAt = null;
      return this.rows;
    }
    if (mtime !== this.loadedAt) {
      this.rows = JSON.parse(readFileSync(this.path, "utf8")).logins ?? [];
      this.loadedAt = mtime;
    }
    return this.rows;
  }

  save(rows) {
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    const tmp = `${this.path}.${process.pid}`;
    writeFileSync(tmp, JSON.stringify({ logins: rows }, null, 2), { mode: 0o600 });
    renameSync(tmp, this.path);
    this.loadedAt = null;
  }
}

// What a login looks like to a caller: never the signed-in words.
export function view(row) {
  const state = row.state ?? {};
  return {
    name: row.name,
    url: row.url,
    status: state.status ?? null,
    since: state.since ?? null,
    previous: state.previous ?? null,
    checked_at: state.checked_at ?? null,
    detail: state.detail ?? null,
    error: state.error ?? null
  };
}
