import { renderToString } from "react-dom/server";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import { GooeyToaster } from "@/components/ui/goey-toaster";
const messages = {
  common: {
    toast: {
      done: "Done",
      failed: "Failed",
      notice: "Notice",
    },
  },
};

describe("GooeyToaster hydration safety", () => {
  it("renders empty on SSR so client-only media queries never cause hydration mismatch", () => {
    const html = renderToString(
      <NextIntlClientProvider locale="en" messages={messages}>
        <GooeyToaster spring />
      </NextIntlClientProvider>,
    );
    expect(html).toBe("");
  });

  it("mounts toaster after client effect runs", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <GooeyToaster spring />
      </NextIntlClientProvider>,
    );
    expect(container.querySelector("section, ol, div")).not.toBeNull();
  });
});
