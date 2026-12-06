import type { HostBuildInfo } from "./hostBridge.ts";

export interface WebBuildInfo {
  readonly gitHash: string;
  readonly buildTimeUtc: string;
  readonly useUtc?: boolean;
}

export function getWebBuildInfo(): WebBuildInfo {
  const gitHash =
    typeof __BUILD_HASH__ === "string" && __BUILD_HASH__.length > 0 ? __BUILD_HASH__ : "dev";
  const buildTimeUtc = typeof __BUILD_TIME_UTC__ === "string" ? __BUILD_TIME_UTC__ : "";
  const useUtc = typeof __BUILD_TIME_USE_UTC__ === "boolean" ? __BUILD_TIME_USE_UTC__ : false;
  return { gitHash, buildTimeUtc, useUtc };
}

export function formatBuildTimestamp(isoUtc: string, useUtc = false): string {
  if (!isoUtc) {
    return "";
  }
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const year = useUtc ? date.getUTCFullYear() : date.getFullYear();
  const month = String((useUtc ? date.getUTCMonth() : date.getMonth()) + 1).padStart(2, "0");
  const day = String(useUtc ? date.getUTCDate() : date.getDate()).padStart(2, "0");
  const hours24 = useUtc ? date.getUTCHours() : date.getHours();
  const minutes = String(useUtc ? date.getUTCMinutes() : date.getMinutes()).padStart(2, "0");
  const meridiem = hours24 >= 12 ? "pm" : "am";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;

  return `${String(year)}-${month}-${day} ${String(hours12)}:${minutes}${meridiem}`;
}

export function formatBuildStampLines(
  web: WebBuildInfo,
  host?: HostBuildInfo | null,
): readonly string[] {
  const useUtc = web.useUtc === true;
  const webTime = formatBuildTimestamp(web.buildTimeUtc, useUtc);
  const webCore = [web.gitHash, webTime].filter((part) => part.length > 0).join(" · ");

  if (!host) {
    return webCore.length > 0 ? [webCore] : [];
  }

  const hostVersion = host.version ? `v${host.version.replace(/^v/i, "")}` : "";
  const hostTime = host.buildTimeUtc ? formatBuildTimestamp(host.buildTimeUtc, useUtc) : "";
  const hostCore = [hostVersion, host.gitHash ?? "", hostTime]
    .filter((part) => part.length > 0)
    .join(" · ");

  const lines: string[] = [];
  if (webCore.length > 0) {
    lines.push(`web  ${webCore}`);
  }
  if (hostCore.length > 0) {
    lines.push(`uwp  ${hostCore}`);
  }
  return lines;
}
