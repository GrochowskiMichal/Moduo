// AC10 (specs/auth-onboarding.md, AO-4): O1 asks the name; the photo button
// opens the file picker, then O1b's crop, then O1c; Remove clears it; the photo
// uploads on Continue. jsdom can't decode images or draw a canvas, so
// photo-image.ts is mocked; the crop geometry is covered in photo-crop.test.ts.
// Run: bun run --cwd apps/app test src/features/onboarding/photo-step.test.tsx
import { afterEach, beforeEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { ModuoRuntime } from "@/lib/runtime.types";

const h = rs.hoisted(() => ({
  uploads: [] as Array<{ userId: string; file: File }>,
  uploadFails: false,
  decodes: true,
  nextUrl: "blob:test/source",
}));

rs.mock("../branding/upload-image", () => ({
  uploadProfileAvatar: async (userId: string, file: File) => {
    if (h.uploadFails) throw new Error("storage down");
    h.uploads.push({ userId, file });
    return `https://cdn.example/avatars/profiles/${userId}/avatar.jpg`;
  },
}));

rs.mock("./photo-image", () => ({
  loadPhoto: async () => (h.decodes ? { url: h.nextUrl, width: 1600, height: 1200 } : null),
  releasePhoto: () => {},
  renderCrop: async () => new File([new Uint8Array(2048)], "avatar.jpg", { type: "image/jpeg" }),
}));

import { YOU_COPY } from "./copy";
import { type You, YouStep } from "./photo-step";
import { saveYou } from "./save-you";

const USER = "00000000-0000-4000-8000-0000000000b4";

function fakeRuntime(opts: { nameFails?: boolean } = {}) {
  const calls = { names: [] as string[], avatars: [] as Array<string | null> };
  const runtime = {
    localStore: { get: async () => null, set: async () => {}, remove: async () => {} },
    auth: {
      async updateDisplayName(displayName: string) {
        calls.names.push(displayName);
        return {
          data: { displayName },
          error: opts.nameFails ? { message: "profiles update failed" } : null,
        };
      },
      async updateAvatarUrl(avatarUrl: string | null) {
        calls.avatars.push(avatarUrl);
        return { data: { avatarUrl }, error: null };
      },
    },
  } as unknown as ModuoRuntime;
  return { runtime, calls };
}

function photoFile(name = "me.jpg", size = 200_000, type = "image/jpeg") {
  const file = new File([new Uint8Array(8)], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

function fileInput(): HTMLInputElement {
  const el = document.querySelector<HTMLInputElement>('[data-slot="you-step"] input[type="file"]');
  if (!el) throw new Error("no file input");
  return el;
}

async function pick(file: File) {
  await act(async () => {
    fireEvent.change(fileInput(), { target: { files: [file] } });
  });
}

function nameField() {
  return screen.getByRole("textbox", { name: YOU_COPY.nameLabel });
}

function openPhotoMenu() {
  fireEvent.pointerDown(screen.getByRole("button", { name: YOU_COPY.yourPhoto }), {
    button: 0,
    pointerType: "mouse",
  });
}

function renderStep(onContinue: (you: You) => void, props: { error?: string | null } = {}) {
  return render(<YouStep step={1} count={4} onContinue={onContinue} {...props} />);
}

// Radix Slider measures its thumb; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

// jsdom has no layout: give the crop box and its circle the token sizes.
const realRect = Element.prototype.getBoundingClientRect;
Element.prototype.getBoundingClientRect = function rect(this: Element) {
  const crop = this.getAttribute("data-slot") === "photo-crop";
  const ring = this.parentElement?.getAttribute("data-slot") === "photo-crop";
  if (!crop && !ring) return realRect.call(this);
  const [width, height] = crop ? [392, 240] : [184, 184];
  return { x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height, toJSON() {} };
};

beforeEach(() => {
  h.uploads = [];
  h.uploadFails = false;
  h.decodes = true;
  h.nextUrl = "blob:test/source";
});

afterEach(() => {
  cleanup();
});

describe("YouStep: pick, crop, remove, upload on continue", () => {
  it("asks the name with the step bar, and Continue waits for a name", () => {
    renderStep(() => {});
    screen.getByRole("heading", { name: YOU_COPY.title });
    screen.getByText("Step 1 of 4");
    const go = screen.getByRole("button", { name: YOU_COPY.continue }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    fireEvent.change(nameField(), { target: { value: "Tom Becker" } });
    expect(go.disabled).toBe(false);
  });

  it("the photo button opens the system file picker", () => {
    renderStep(() => {});
    const clicked = rs.spyOn(fileInput(), "click").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: YOU_COPY.addPhoto }));
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("picks, crops, shows the photo, removes it, and uploads nothing before Continue", async () => {
    const { runtime, calls } = fakeRuntime();
    let result: Awaited<ReturnType<typeof saveYou>> | null = null;
    renderStep(async (you) => {
      result = await saveYou(runtime, USER, you);
    });
    fireEvent.change(nameField(), { target: { value: "Tom Becker" } });

    // O1b: the crop.
    await pick(photoFile());
    screen.getByRole("heading", { name: YOU_COPY.cropTitle });
    screen.getByText(YOU_COPY.cropDescription);
    screen.getByRole("slider", { name: YOU_COPY.zoom });

    // Cancel goes back to O1 with nothing set.
    fireEvent.click(screen.getByRole("button", { name: YOU_COPY.cancel }));
    screen.getByRole("button", { name: YOU_COPY.addPhoto });

    // O1c: Use photo shows it; the name keeps its value.
    await pick(photoFile());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: YOU_COPY.usePhoto }));
    });
    screen.getByRole("button", { name: YOU_COPY.yourPhoto });
    expect((nameField() as HTMLInputElement).value).toBe("Tom Becker");

    // Remove clears it.
    openPhotoMenu();
    screen.getByRole("menuitem", { name: YOU_COPY.changePhoto });
    fireEvent.click(screen.getByRole("menuitem", { name: YOU_COPY.removePhoto }));
    screen.getByRole("button", { name: YOU_COPY.addPhoto });
    expect(screen.queryByRole("button", { name: YOU_COPY.yourPhoto })).toBeNull();
    expect(h.uploads).toHaveLength(0);

    // A photo picked then removed is never stored.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: YOU_COPY.continue }));
    });
    expect(h.uploads).toHaveLength(0);
    expect(calls.names).toEqual(["Tom Becker"]);
    expect(calls.avatars).toEqual([]);
    expect(result).toEqual({ ok: true, photoFailed: false });
  });

  it("uploads the cropped photo once, on Continue", async () => {
    const { runtime, calls } = fakeRuntime();
    renderStep(async (you) => {
      await saveYou(runtime, USER, you);
    });
    fireEvent.change(nameField(), { target: { value: "Tom Becker" } });
    await pick(photoFile());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: YOU_COPY.usePhoto }));
    });
    expect(h.uploads).toHaveLength(0);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: YOU_COPY.continue }));
    });
    expect(h.uploads).toHaveLength(1);
    expect(h.uploads[0].userId).toBe(USER);
    expect(h.uploads[0].file.type).toBe("image/jpeg");
    expect(calls.avatars).toEqual([`https://cdn.example/avatars/profiles/${USER}/avatar.jpg`]);
  });

  it("dropping a photo on the card opens the crop", async () => {
    renderStep(() => {});
    const card = document.querySelector('[data-slot="you-step"]');
    if (!card) throw new Error("no card");
    await act(async () => {
      fireEvent.drop(card, { dataTransfer: { types: ["Files"], files: [photoFile()] } });
    });
    screen.getByRole("heading", { name: YOU_COPY.cropTitle });
  });

  it("a second photo dropped on an open crop starts from zoom 1", async () => {
    renderStep(() => {});
    await pick(photoFile());
    const slider = screen.getByRole("slider", { name: YOU_COPY.zoom });
    fireEvent.keyDown(slider, { key: "End" });
    expect(screen.getByRole("slider").getAttribute("aria-valuenow")).toBe("3");
    const card = document.querySelector('[data-slot="you-step"]');
    if (!card) throw new Error("no card");
    h.nextUrl = "blob:test/second";
    await act(async () => {
      fireEvent.drop(card, { dataTransfer: { types: ["Files"], files: [photoFile("b.jpg")] } });
    });
    expect(screen.getByRole("slider").getAttribute("aria-valuenow")).toBe("1");
  });

  it("the crop takes focus, and a non-photo dropped on it hands focus back at once", async () => {
    renderStep(() => {});
    await pick(photoFile());
    expect(document.activeElement?.getAttribute("data-slot")).toBe("photo-crop");
    const card = document.querySelector('[data-slot="you-step"]');
    if (!card) throw new Error("no card");
    await act(async () => {
      fireEvent.drop(card, {
        dataTransfer: {
          types: ["Files"],
          files: [photoFile("notes.pdf", 1000, "application/pdf")],
        },
      });
    });
    screen.getByText(YOU_COPY.notAPhoto);
    const add = screen.getByRole("button", { name: YOU_COPY.addPhoto });
    expect(document.activeElement).toBe(add);
    // The next render must not pull focus anywhere (it once jumped on the first keystroke).
    nameField().focus();
    fireEvent.change(nameField(), { target: { value: "T" } });
    expect(document.activeElement).toBe(nameField());
  });

  it("a failed save after a rejected file shows the save's line, not the old one", async () => {
    const view = renderStep(() => {});
    fireEvent.change(nameField(), { target: { value: "Tom" } });
    await pick(photoFile("notes.pdf", 1000, "application/pdf"));
    screen.getByText(YOU_COPY.notAPhoto);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: YOU_COPY.continue }));
    });
    view.rerender(
      <YouStep step={1} count={4} onContinue={() => {}} error={YOU_COPY.nameNotSaved} />,
    );
    expect(screen.getByRole("alert").textContent).toBe(YOU_COPY.nameNotSaved);
    expect(screen.queryByText(YOU_COPY.notAPhoto)).toBeNull();
  });

  it("a 12 MB file keeps O1 with the not-a-photo line", async () => {
    renderStep(() => {});
    await pick(photoFile("big.jpg", 12 * 1024 * 1024));
    screen.getByText(YOU_COPY.notAPhoto);
    expect(screen.queryByRole("heading", { name: YOU_COPY.cropTitle })).toBeNull();
  });

  it("a file that isn't a photo, or doesn't decode (HEIC off Safari), shows the same line", async () => {
    renderStep(() => {});
    await pick(photoFile("notes.pdf", 1000, "application/pdf"));
    screen.getByText(YOU_COPY.notAPhoto);

    cleanup();
    h.decodes = false;
    renderStep(() => {});
    await pick(photoFile("IMG_0001.HEIC", 1000, ""));
    screen.getByText(YOU_COPY.notAPhoto);
    expect(screen.queryByRole("heading", { name: YOU_COPY.cropTitle })).toBeNull();
  });

  it("shows a failed name save under the field", () => {
    renderStep(() => {}, { error: YOU_COPY.nameNotSaved });
    screen.getByRole("alert");
    screen.getByText(YOU_COPY.nameNotSaved);
  });
});

describe("saveYou", () => {
  it("stops when the name doesn't save, and uploads nothing", async () => {
    const { runtime } = fakeRuntime({ nameFails: true });
    const photo = photoFile();
    expect(await saveYou(runtime, USER, { name: "Tom", photo })).toEqual({ ok: false });
    expect(h.uploads).toHaveLength(0);
  });

  it("a failed upload still saves the name and goes on", async () => {
    h.uploadFails = true;
    const { runtime, calls } = fakeRuntime();
    expect(await saveYou(runtime, USER, { name: "Tom", photo: photoFile() })).toEqual({
      ok: true,
      photoFailed: true,
    });
    expect(calls.names).toEqual(["Tom"]);
    expect(calls.avatars).toEqual([]);
  });
});
