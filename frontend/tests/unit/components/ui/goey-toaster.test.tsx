import { beforeEach, describe, expect, it, vi } from "vitest";
import { GooeyToaster, gooeyToast } from "@/components/ui/goey-toaster";
import { renderWithIntl } from "@tests/helpers/intl";

const show = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}));
vi.mock("goey-toast", () => ({
  gooeyToast: show,
  GooeyToaster: () => null,
}));

describe("toasts", () => {
  beforeEach(() => vi.clearAllMocks());

  it("passes a call through unchanged while no toaster is mounted", () => {
    gooeyToast.success("Saved");
    expect(show.success).toHaveBeenCalledWith("Saved");
  });

  it("gives every toast a title and one line, in the reader's language", () => {
    renderWithIntl(<GooeyToaster spring={false} />, { locale: "vi" });
    gooeyToast.success("Đã lưu");
    expect(show.success).toHaveBeenCalledWith(
      "Đã lưu",
      expect.objectContaining({ description: "Xong rồi, bạn làm tiếp nhé!" }),
    );
    gooeyToast.success("Đã gửi", { description: "Chờ tin nhé." });
    expect(show.success).toHaveBeenLastCalledWith(
      "Đã gửi",
      expect.objectContaining({ description: "Chờ tin nhé." }),
    );
  });

  it("puts a success that is too long for the title in the body", () => {
    renderWithIntl(<GooeyToaster spring={false} />);
    const text =
      "Submission withdrawn. You can edit the posting and submit it again.";
    gooeyToast.success(text);
    expect(show.success).toHaveBeenCalledWith(
      "All set. Carry on!",
      expect.objectContaining({ description: text }),
    );
  });

  it("puts a long error in the body, where it can wrap", () => {
    renderWithIntl(<GooeyToaster spring={false} />);
    gooeyToast.error("The topic has questions. Move them before deleting it.");
    expect(show.error).toHaveBeenCalledWith(
      "That didn't work",
      expect.objectContaining({
        description: "The topic has questions. Move them before deleting it.",
      }),
    );
  });
});
