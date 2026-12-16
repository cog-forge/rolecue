import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { MessageScroller } from "@/components/ui/message-scroller";

describe("MessageScroller labels (UXN-09)", () => {
  it("names its regions in the active language", () => {
    renderWithIntl(
      <MessageScroller
        messages={[{ id: "1", content: "Xin chào", from: "user" }]}
        renderMessage={(message) => <p>{message.content}</p>}
      />,
      { locale: "vi" },
    );
    expect(
      screen.getByRole("navigation", { name: "Điều hướng tin nhắn của bạn" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("log", { name: "Các tin nhắn trong bản ghi phỏng vấn" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Chuyển đến tin nhắn của bạn: Xin chào",
      }),
    ).toBeInTheDocument();
  });
});
