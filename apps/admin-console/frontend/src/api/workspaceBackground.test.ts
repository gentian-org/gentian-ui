import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth/oidc", () => ({
  getAccessToken: () => "person-token",
  isEdgeSession: () => false,
  redirectToLoginForExpiredSession: () => undefined,
}));

import { fetchWorkspaceBackground, removeWorkspaceBackground, uploadWorkspaceBackground } from "./admin";
import { ApiError } from "./client";

function answered(response: Response) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("the workspace's desktop background", () => {
  it("is the image the desktop holds", async () => {
    const fetchMock = answered(new Response("image", { status: 200, headers: { "Content-Type": "image/png" } }));
    const blob = await fetchWorkspaceBackground("acme");
    expect(await blob?.text()).toBe("image");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/admin/tenant-background?tenant=acme");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer person-token");
  });

  it("is none while the workspace has not set one", async () => {
    const none = new Response(JSON.stringify({ detail: "none" }), { status: 404 });
    answered(none);
    expect(await fetchWorkspaceBackground("acme")).toBeNull();
    // The answer's body is discarded: left unread, the request stays open in the browser.
    expect(none.bodyUsed).toBe(true);
  });

  it("says why it cannot be had, with the status the screen reads", async () => {
    answered(new Response(JSON.stringify({ detail: "set elsewhere" }), { status: 409 }));
    const refusal = await fetchWorkspaceBackground("other").catch((err: unknown) => err);
    expect(refusal).toBeInstanceOf(ApiError);
    expect((refusal as ApiError).status).toBe(409);
    expect((refusal as ApiError).detail).toBe("set elsewhere");
  });

  it("is sent as the file's own bytes and type", async () => {
    const fetchMock = answered(new Response(null, { status: 204 }));
    const file = new File(["image"], "wall.webp", { type: "image/webp" });
    await uploadWorkspaceBackground(file, "acme");
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.method).toBe("PUT");
    expect(init?.body).toBe(file);
    expect((init?.headers as Record<string, string>)["Content-Type"]).toBe("image/webp");
  });

  it("a refused upload or removal is an error, a missing image included", async () => {
    answered(new Response(JSON.stringify({ detail: "Upload a JPEG, PNG, WebP or GIF image" }), { status: 415 }));
    const file = new File(["<svg/>"], "wall.svg", { type: "image/svg+xml" });
    await expect(uploadWorkspaceBackground(file, "acme")).rejects.toThrow("Upload a JPEG, PNG, WebP or GIF image");
    answered(new Response(null, { status: 404 }));
    await expect(removeWorkspaceBackground("acme")).rejects.toBeInstanceOf(ApiError);
  });
});
