import { afterEach, describe, expect, it, rs } from "@rstest/core";

import { httpUrlOrNull, openExternalHttpUrl } from "./external-url";

afterEach(() => {
  rs.restoreAllMocks();
});

describe("Join opens only http(s) links", () => {
  it("keeps http and https links", () => {
    expect(httpUrlOrNull("https://meet.google.com/abc-defg-hij")).toBe(
      "https://meet.google.com/abc-defg-hij",
    );
    expect(httpUrlOrNull(" http://example.com/room ")).toBe("http://example.com/room");
  });

  it("refuses other schemes, bare words and nothing", () => {
    expect(httpUrlOrNull("javascript:alert(1)")).toBeNull();
    expect(httpUrlOrNull("JavaScript:alert(1)")).toBeNull();
    expect(httpUrlOrNull("data:text/html,<p>hi</p>")).toBeNull();
    expect(httpUrlOrNull("file:///etc/hosts")).toBeNull();
    expect(httpUrlOrNull("Room 4")).toBeNull();
    expect(httpUrlOrNull("")).toBeNull();
    expect(httpUrlOrNull(null)).toBeNull();
  });

  it("opens an https link and never a javascript: or data: one", () => {
    const open = rs.spyOn(window, "open").mockImplementation(() => null);
    expect(openExternalHttpUrl("javascript:alert(1)")).toBe(false);
    expect(openExternalHttpUrl("data:text/html,<p>hi</p>")).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(openExternalHttpUrl("https://zoom.us/j/1")).toBe(true);
    expect(open).toHaveBeenCalledWith("https://zoom.us/j/1", "_blank", "noopener,noreferrer");
  });
});
