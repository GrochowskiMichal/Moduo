/**
 * The desktop release version (_desktop-release.yml), from the committed VERSION
 * file. The web deploys read VERSION directly (app-staging.yml, app-preview.yml
 * add `-rc`; _deploy-web.yml ships it as is), so the channels line up:
 *
 *   production web (a v2026.12.9.0 tag)      → 2026.1209.0
 *   staging and preview web                  → 2026.1209.0-rc
 *   production desktop                       → 2026.1209.0
 *   staging desktop                          → 2026.1209.0-rc.<run number>
 *
 * The desktop updater only offers a version higher than the installed one
 * (semver, so 2026.1209.0-rc.5 > 1.9.3 and 2026.1209.0 > 2026.1209.0-rc.5). A production
 * release therefore needs a VERSION bump; `assert-newer` fails the release
 * before any build minutes are spent when it doesn't have one.
 *
 * Calendar versions (VER-1, specs/calver.md). A release cut on 9 Dec 2026 is:
 *
 *   release tag    v2026.12.9.0     git, /release, release.yml, the GitHub release
 *   app version    2026.1209.0      VERSION, Tauri, the updater, releases.json (YEAR.MMDD.REVISION,
 *                                   valid SemVer; January drops the zero: 2027.105.0)
 *   build number   202612090000     macOS CFBundleVersion, Settings → About
 *
 * REVISION counts the releases cut that day, from 0; every part is at most 9999. Releases before
 * the switch (1.x) keep their versions and their vX.Y.Z tags: a major below 2000 is one of them.
 *
 * CLI (used by the workflows and scripts):
 *   node scripts/release/version.mjs desktop <staging|production> <run-number>
 *   node scripts/release/version.mjs assert-newer <candidate> <published|"">
 *   node scripts/release/version.mjs tag <version>       v2026.12.9.0 for 2026.1209.0
 *   node scripts/release/version.mjs version <tag>       2026.1209.0 for v2026.12.9.0
 *   node scripts/release/version.mjs build <version>     202612090000 for 2026.1209.0
 *   node scripts/release/version.mjs today               today's date in Warsaw, YYYY-MM-DD
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** The base version from VERSION (`1.1.0`); throws on anything else. */
export function readBaseVersion(file = path.join(root, "VERSION")) {
  const base = fs.readFileSync(file, "utf8").trim();
  if (!/^\d+\.\d+\.\d+$/.test(base)) {
    throw new Error(`VERSION must be MAJOR.MINOR.PATCH, got "${base}"`);
  }
  return base;
}

// ── calendar versions ────────────────────────────────────────────────────────

/** The first year of calendar versions: a lower major is a 1.x SemVer release. */
const CALVER_YEAR = 2000;
/** The largest REVISION (and the Windows installer's limit per part). */
const MAX_REVISION = 9999;
/** A number without a leading zero. */
const NUM = "(0|[1-9]\\d*)";
const LEGACY = /^(\d+)\.(\d+)\.(\d+)$/;

function isDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isLegacy(version) {
  const m = LEGACY.exec(version);
  return Boolean(m) && Number(m[1]) < CALVER_YEAR;
}

function checkedCalVer(year, month, day, revision, what) {
  if (year < CALVER_YEAR || year > 9999 || !isDate(year, month, day) || revision > MAX_REVISION) {
    throw new Error(`Not a calendar ${what}`);
  }
  return { year, month, day, revision };
}

/** The date and revision of an app version (2026.1209.0); throws on anything else. */
function parseCalVer(version) {
  const m = new RegExp(`^(\\d{4})\\.([1-9]\\d{2,3})\\.${NUM}$`).exec(String(version));
  if (!m) throw new Error(`Not a calendar version: "${version}" (YYYY.MMDD.N)`);
  const mmdd = Number(m[2]);
  return checkedCalVer(
    Number(m[1]),
    Math.floor(mmdd / 100),
    mmdd % 100,
    Number(m[3]),
    `version: "${version}"`,
  );
}

const calVer = ({ year, month, day, revision }) => `${year}.${month * 100 + day}.${revision}`;

/** True for a version a release can carry: a calendar version, or a 1.x-era X.Y.Z. */
export function isReleaseVersion(version) {
  if (isLegacy(version)) return true;
  try {
    parseCalVer(version);
    return true;
  } catch {
    return false;
  }
}

/** The app version a release tag ships: v2026.12.9.0 → 2026.1209.0, v1.9.3 → 1.9.3. */
export function versionForTag(tag) {
  const legacy = /^v(\d+\.\d+\.\d+)$/.exec(String(tag));
  if (legacy && isLegacy(legacy[1])) return legacy[1];
  const m = new RegExp(`^v(\\d{4})\\.${NUM}\\.${NUM}\\.${NUM}$`).exec(String(tag));
  if (!m) throw new Error(`Not a release tag: "${tag}" (vYYYY.M.D.N)`);
  const [year, month, day, revision] = m.slice(1).map(Number);
  return calVer(checkedCalVer(year, month, day, revision, `tag: "${tag}"`));
}

/** The release tag of an app version: 2026.1209.0 → v2026.12.9.0, 1.9.3 → v1.9.3. */
export function tagForVersion(version) {
  if (isLegacy(version)) return `v${version}`;
  const { year, month, day, revision } = parseCalVer(version);
  return `v${year}.${month}.${day}.${revision}`;
}

/** The build number of an app version: 2026.1209.0 → 202612090000 (calendar versions only). */
export function buildNumber(version) {
  const { year, month, day, revision } = parseCalVer(version);
  const pad = (n, width) => String(n).padStart(width, "0");
  return `${year}${pad(month, 2)}${pad(day, 2)}${pad(revision, 4)}`;
}

/** A moment's date in Warsaw (the founders' day), YYYY-MM-DD. */
export function warsawDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/**
 * The next release's version for a date (YYYY-MM-DD): that day's next free revision among the
 * versions already released.
 */
export function nextCalVer(date, released) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date));
  if (!m) throw new Error(`date must be YYYY-MM-DD (got "${date}")`);
  const [year, month, day] = m.slice(1).map(Number);
  checkedCalVer(year, month, day, 0, `date: "${date}"`);
  let revision = 0;
  for (const version of released) {
    if (isLegacy(version)) continue;
    let v;
    try {
      v = parseCalVer(version);
    } catch {
      continue;
    }
    if (v.year === year && v.month === month && v.day === day) {
      revision = Math.max(revision, v.revision + 1);
    }
  }
  return calVer(checkedCalVer(year, month, day, revision, `revision for ${date}`));
}

// ── channels ─────────────────────────────────────────────────────────────────

/** The desktop version for a release channel. */
export function desktopVersion(base, channel, runNumber) {
  if (channel === "production") return base;
  if (channel !== "staging") throw new Error(`Unknown channel "${channel}"`);
  if (!/^\d+$/.test(String(runNumber ?? ""))) {
    throw new Error(`Staging needs a numeric run number, got "${runNumber}"`);
  }
  return `${base}-rc.${runNumber}`;
}

/** Semver order: negative when a < b, 0 when equal, positive when a > b. */
export function compareVersions(a, b) {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) throw new Error(`Not a semver version: "${pa ? b : a}"`);
  for (let i = 1; i <= 3; i += 1) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d;
  }
  // A pre-release sorts before its release (1.1.0-rc.9 < 1.1.0).
  if (!pa[4] || !pb[4]) return (pa[4] ? -1 : 0) - (pb[4] ? -1 : 0);
  const xa = pa[4].split(".");
  const xb = pb[4].split(".");
  for (let i = 0; i < Math.max(xa.length, xb.length); i += 1) {
    if (xa[i] === undefined) return -1;
    if (xb[i] === undefined) return 1;
    const na = /^\d+$/.test(xa[i]);
    const nb = /^\d+$/.test(xb[i]);
    if (na && nb) {
      const d = Number(xa[i]) - Number(xb[i]);
      if (d !== 0) return d;
    } else if (na !== nb) {
      return na ? -1 : 1;
    } else if (xa[i] !== xb[i]) {
      return xa[i] < xb[i] ? -1 : 1;
    }
  }
  return 0;
}

function main(argv) {
  const [command, ...args] = argv;
  if (command === "desktop") {
    const [channel, runNumber] = args;
    console.log(desktopVersion(readBaseVersion(), channel, runNumber));
    return 0;
  }
  if (command === "assert-newer") {
    const [candidate, published] = args;
    if (!published) {
      console.log(`No published version; ${candidate} is the first.`);
      return 0;
    }
    if (compareVersions(candidate, published) > 0) {
      console.log(`${candidate} > ${published}: installed apps will update.`);
      return 0;
    }
    console.error(
      `::error::${candidate} is not newer than the published ${published}, so installed apps would never update. Bump VERSION and run again.`,
    );
    return 1;
  }
  const convert = { tag: tagForVersion, version: versionForTag, build: buildNumber }[command];
  if (convert) {
    try {
      console.log(convert(args[0] ?? ""));
      return 0;
    } catch (error) {
      console.error(`::error::${error.message}`);
      return 1;
    }
  }
  if (command === "today") {
    console.log(warsawDate());
    return 0;
  }
  console.error(
    "usage: version.mjs desktop <channel> <run> | assert-newer <candidate> <published> | tag <version> | version <tag> | build <version> | today",
  );
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
