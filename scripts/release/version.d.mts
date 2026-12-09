// Types for version.mjs (plain JS so the workflows run it with node, no build step).

export function readBaseVersion(file?: string): string;
export function desktopVersion(base: string, channel: string, runNumber: string | number): string;
export function compareVersions(a: string, b: string): number;
export function isReleaseVersion(version: string): boolean;
export function versionForTag(tag: string): string;
export function tagForVersion(version: string): string;
export function buildNumber(version: string): string;
export function warsawDate(now?: Date): string;
export function nextCalVer(date: string, released: string[]): string;
