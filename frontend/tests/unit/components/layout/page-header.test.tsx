import { afterEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PageHeader } from "@/components/layout/page-header";

afterEach(() => {
  document.title = "";
});

describe("PageHeader document title (UXN-05)", () => {
  it("names the tab after the page heading and restores it on unmount", () => {
    document.title = "RoleCue";
    const view = render(<PageHeader title="Billing" />);
    expect(document.title).toBe("Billing | RoleCue");
    view.unmount();
    expect(document.title).toBe("RoleCue");
  });

  it("leaves the title alone when the heading is not plain text", () => {
    document.title = "RoleCue";
    render(<PageHeader title={<span>Billing</span>} />);
    expect(document.title).toBe("RoleCue");
  });
});
