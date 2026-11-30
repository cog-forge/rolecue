import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CopyButton } from "@/features/auth/components/copy-button";

function clipboard(writeText: (value: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
}

describe("copy button", () => {
  afterEach(() => vi.useRealTimers());

  it("copies the value, swaps to the check and announces it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    clipboard(writeText);
    renderWithIntl(<CopyButton value="JBSWY3DP" label="Copy setup key" />);
    fireEvent.click(screen.getByRole("button", { name: "Copy setup key" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Copied to clipboard.",
      ),
    );
    expect(writeText).toHaveBeenCalledWith("JBSWY3DP");
    expect(document.querySelector('[data-slot="copy-icon"]')).toHaveAttribute(
      "data-state",
      "copied",
    );
  });

  it("tells the user to copy manually when the clipboard is blocked", async () => {
    clipboard(vi.fn().mockRejectedValue(new Error("denied")));
    renderWithIntl(
      <CopyButton value="codes" label="Copy codes">
        Copy codes
      </CopyButton>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy codes" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(/copy it manually/),
    );
    expect(document.querySelector('[data-slot="copy-icon"]')).toHaveAttribute(
      "data-state",
      "failed",
    );
  });

  it("keeps the latest clipboard result when an earlier attempt finishes later", async () => {
    const first = Promise.withResolvers<void>();
    const writeText = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(undefined);
    clipboard(writeText);
    renderWithIntl(<CopyButton value="codes" label="Copy codes" />);
    const button = screen.getByRole("button", { name: "Copy codes" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Copied to clipboard.",
      ),
    );
    await act(async () => first.reject(new Error("denied")));
    expect(screen.getByRole("status")).toHaveTextContent(
      "Copied to clipboard.",
    );
  });
});
