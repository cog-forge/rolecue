import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import { DeviceNotice } from "@/features/interview-setup/components/device-notice";

const webgl = vi.hoisted(() => ({ available: true }));
vi.mock("@/components/avatar-viewer/webgl", () => ({
  isWebGLAvailable: () => webgl.available,
}));

const original = window.matchMedia;
function screenIs(handheld: boolean) {
  window.matchMedia = (query: string) =>
    ({
      matches: handheld && query.includes("max-width"),
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => true,
    }) as MediaQueryList;
}

describe("DeviceNotice (U6)", () => {
  beforeEach(() => {
    webgl.available = true;
    screenIs(false);
  });
  afterEach(() => {
    window.matchMedia = original;
  });

  it("stays out of the way on a desktop browser with WebGL", () => {
    renderWithIntl(<DeviceNotice />);
    expect(screen.queryByTestId("device-notice")).not.toBeInTheDocument();
  });

  it("warns on a phone, a tablet or a narrow window", () => {
    screenIs(true);
    renderWithIntl(<DeviceNotice />, { locale: "vi" });
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent(
      "Nên dùng máy tính cho buổi phỏng vấn này",
    );
    expect(notice).toHaveTextContent("Bạn vẫn có thể tiếp tục.");
  });

  it("explains the simpler room when the browser has no WebGL", () => {
    webgl.available = false;
    renderWithIntl(<DeviceNotice />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "This browser cannot show the 3D interviewer",
    );
  });
});
