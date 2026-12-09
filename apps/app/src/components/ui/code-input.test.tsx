// AO-1 (specs/auth-onboarding.md AC5): the six-slot code is one real field
// marked as a one-time code, so paste and the browser's code suggestion fill
// all six, and the sixth digit (or Enter) submits once.

import { afterEach, describe, expect, it, rs } from "@rstest/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

import { CodeInput, extractCode } from "./code-input";

afterEach(() => cleanup());

function Harness({
  onComplete,
  start = "",
}: {
  onComplete: (code: string) => void;
  start?: string;
}) {
  const [value, setValue] = useState(start);
  return <CodeInput value={value} onChange={setValue} onComplete={onComplete} />;
}

const field = () => screen.getByLabelText("Sign-in code") as HTMLInputElement;

/** jsdom has no ClipboardEvent: a paste event carrying clipboardData. */
function paste(el: HTMLElement, text: string) {
  fireEvent.paste(el, { clipboardData: { getData: () => text } });
}

describe("extractCode", () => {
  it("takes six digits with or without a space or dash", () => {
    expect(extractCode("482913")).toBe("482913");
    expect(extractCode("482 913")).toBe("482913");
    expect(extractCode("482-913")).toBe("482913");
  });

  it("finds the code inside a sentence", () => {
    expect(extractCode("Your Moduo code is 482 913. It works once.")).toBe("482913");
  });

  it("never takes digits from a date or a phone number before the code", () => {
    expect(extractCode("Sent 2026-12-01. Your code is 482 913.")).toBe("482913");
    expect(extractCode("Call +48 600 700 800, code 482-913")).toBe("482913");
    expect(extractCode("Order 12, code 4829")).toBe("");
  });

  it("keeps a partial code, and nothing from other text", () => {
    expect(extractCode("48")).toBe("48");
    expect(extractCode("4-8 2")).toBe("482");
    expect(extractCode("code: 4-8")).toBe("");
  });
});

describe("paste, autofill, submit", () => {
  it("is one numeric field marked as a one-time code, six long", () => {
    render(<Harness onComplete={() => {}} />);
    const input = field();
    expect(input.getAttribute("autocomplete")).toBe("one-time-code");
    expect(input.getAttribute("inputmode")).toBe("numeric");
    expect(input.getAttribute("maxlength")).toBe("6");
    expect(document.querySelectorAll('[data-slot="input-otp-slot"]')).toHaveLength(6);
    expect(document.querySelectorAll('[data-slot="input-otp-separator"]')).toHaveLength(1);
  });

  it("fills all six from a paste with a space and submits once", async () => {
    const onComplete = rs.fn();
    render(<Harness onComplete={onComplete} />);
    const input = field();
    input.focus();
    await act(async () => {
      paste(input, "482 913");
    });
    expect(input.value).toBe("482913");
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("482913");
    const slots = [...document.querySelectorAll('[data-slot="input-otp-slot"]')];
    expect(slots.map((s) => s.textContent).join("")).toBe("482913");
  });

  it("replaces digits already typed when a whole code is pasted", async () => {
    const onComplete = rs.fn();
    render(<Harness onComplete={onComplete} start="48" />);
    const input = field();
    input.focus();
    input.setSelectionRange(2, 2);
    await act(async () => {
      paste(input, "482 913");
    });
    expect(input.value).toBe("482913");
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("482913");
  });

  it("replaces an expired code with a pasted new one and checks it", async () => {
    const onComplete = rs.fn();
    render(<Harness onComplete={onComplete} start="111111" />);
    const input = field();
    input.focus();
    await act(async () => {
      paste(input, "482-913");
    });
    expect(input.value).toBe("482913");
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("482913");
  });

  it("lets Enter retry once the caller re-enables the field after a check", async () => {
    const onComplete = rs.fn();
    const props = { value: "482913", onChange: () => {}, onComplete };
    const { rerender } = render(<CodeInput {...props} />);
    fireEvent.keyDown(field(), { key: "Enter" });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onComplete).toHaveBeenCalledTimes(1);
    rerender(<CodeInput {...props} disabled />);
    rerender(<CodeInput {...props} />);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onComplete).toHaveBeenCalledTimes(2);
  });

  it("checks the same pasted code again after the caller cleared the field", async () => {
    const onComplete = rs.fn();
    function Clearing() {
      const [value, setValue] = useState("");
      return (
        <CodeInput
          value={value}
          onChange={setValue}
          onComplete={(code) => {
            onComplete(code);
            // The check answers later and the wrong code clears the slots.
            setTimeout(() => setValue(""), 0);
          }}
        />
      );
    }
    render(<Clearing />);
    const input = field();
    input.focus();
    await act(async () => {
      paste(input, "482913");
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(input.value).toBe("");
    await act(async () => {
      paste(input, "482913");
    });
    expect(onComplete).toHaveBeenCalledTimes(2);
  });

  it("fills all six when the browser fills the field (autofill)", async () => {
    const onComplete = rs.fn();
    render(<Harness onComplete={onComplete} />);
    await act(async () => {
      fireEvent.change(field(), { target: { value: "482913" } });
    });
    expect(field().value).toBe("482913");
    expect(onComplete).toHaveBeenCalledWith("482913");
  });

  it("refuses letters", async () => {
    render(<Harness onComplete={() => {}} />);
    await act(async () => {
      fireEvent.change(field(), { target: { value: "48a" } });
    });
    expect(field().value).toBe("");
  });

  it("never submits the same code twice when Enter follows the sixth digit", async () => {
    const onComplete = rs.fn();
    render(<Harness onComplete={onComplete} />);
    await act(async () => {
      fireEvent.change(field(), { target: { value: "482913" } });
    });
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("lets Enter through to a form when nothing listens", () => {
    render(<CodeInput value="482913" onChange={() => {}} />);
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    field().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("submits on Enter with six digits, and not before", () => {
    const onComplete = rs.fn();
    const { rerender } = render(
      <CodeInput value="48291" onChange={() => {}} onComplete={onComplete} />,
    );
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onComplete).not.toHaveBeenCalled();
    rerender(<CodeInput value="482913" onChange={() => {}} onComplete={onComplete} />);
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(onComplete).toHaveBeenCalledWith("482913");
  });

  it("marks a wrong code on the field and every slot", () => {
    render(<CodeInput value="" onChange={() => {}} invalid />);
    expect(field().getAttribute("aria-invalid")).toBe("true");
    for (const s of document.querySelectorAll('[data-slot="input-otp-slot"]')) {
      expect(s.hasAttribute("data-invalid")).toBe(true);
      expect(s.hasAttribute("aria-invalid")).toBe(false);
    }
  });
});
