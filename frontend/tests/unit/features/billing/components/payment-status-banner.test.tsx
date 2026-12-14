import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@tests/helpers/intl";
import {
  MAX_PENDING_POLLS,
  PENDING_POLL_INTERVAL_MS,
  PaymentStatusBanner,
} from "@/features/billing/components/payment-status-banner";

const mocks = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => mocks.params }));
const idle = { isPending: false, isError: false };

beforeEach(() => {
  mocks.params = new URLSearchParams("status=success&code=00&orderCode=123");
});
afterEach(() => {
  vi.useRealTimers();
});

describe("authoritative payment feedback", () => {
  it("waits for verification despite a success redirect, then shows the backend cancellation", () => {
    const onPaymentReturn = vi.fn();
    const { rerender } = renderWithIntl(
      <PaymentStatusBanner
        onPaymentReturn={onPaymentReturn}
        verification={idle}
      />,
    );
    expect(screen.getByText("Verifying Payment")).toBeInTheDocument();
    expect(
      screen.queryByText("Payment Completed Successfully"),
    ).not.toBeInTheDocument();
    expect(onPaymentReturn).toHaveBeenCalledExactlyOnceWith({ orderCode: 123 });
    rerender(
      <PaymentStatusBanner
        onPaymentReturn={onPaymentReturn}
        verification={{
          ...idle,
          variables: 123,
          data: {
            id: "tx",
            amount: 100,
            currency: "COIN",
            status: "cancelled",
            payos_order_code: 123,
          },
        }}
      />,
    );
    expect(screen.getByText("Payment Cancelled")).toBeInTheDocument();
    expect(onPaymentReturn).toHaveBeenCalledTimes(1);
  });

  it.each(["pending", "failed", "success"] as const)(
    "displays verified %s independently of redirect status",
    (status) => {
      mocks.params = new URLSearchParams("cancel=true&orderCode=123");
      renderWithIntl(
        <PaymentStatusBanner
          onPaymentReturn={vi.fn()}
          verification={{
            ...idle,
            variables: 123,
            data: {
              id: "tx",
              amount: 100,
              currency: "COIN",
              status,
              payos_order_code: 123,
            },
          }}
        />,
      );
      expect(
        screen.getByText(
          {
            pending: "Payment Pending",
            failed: "Payment Unsuccessful",
            success: "Payment Completed Successfully",
          }[status],
        ),
      ).toBeInTheDocument();
    },
  );

  it.each([undefined, "123oops", "0", "-1", "9007199254740992"])(
    "does not verify invalid order %s",
    (code) => {
      mocks.params = new URLSearchParams(
        `status=success${code === undefined ? "" : `&orderCode=${code}`}`,
      );
      const verify = vi.fn();
      renderWithIntl(
        <PaymentStatusBanner onPaymentReturn={verify} verification={idle} />,
      );
      expect(screen.getByText("Unable to Verify Payment")).toBeInTheDocument();
      expect(verify).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    "rejects an error or mismatched response and allows retry (%s)",
    (isError) => {
      const verify = vi.fn();
      renderWithIntl(
        <PaymentStatusBanner
          onPaymentReturn={verify}
          verification={{
            ...idle,
            isError,
            variables: 123,
            data: {
              id: "tx",
              amount: 100,
              currency: "COIN",
              status: "success",
              payos_order_code: isError ? 123 : 456,
            },
          }}
        />,
      );
      expect(screen.getByText("Unable to Verify Payment")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Check again" }));
      expect(verify).toHaveBeenLastCalledWith({ orderCode: 123 });
      expect(
        screen.queryByText("Payment Completed Successfully"),
      ).not.toBeInTheDocument();
    },
  );

  it("does not reuse success for a different order", () => {
    renderWithIntl(
      <PaymentStatusBanner
        onPaymentReturn={vi.fn()}
        verification={{
          ...idle,
          variables: 456,
          data: {
            id: "tx",
            amount: 100,
            currency: "COIN",
            status: "success",
            payos_order_code: 456,
          },
        }}
      />,
    );
    expect(screen.getByText("Verifying Payment")).toBeInTheDocument();
  });

  it("polls pending deposits automatically up to the bound and resets on manual retry", () => {
    vi.useFakeTimers();
    const onPaymentReturn = vi.fn();
    renderWithIntl(
      <PaymentStatusBanner
        onPaymentReturn={onPaymentReturn}
        verification={{
          ...idle,
          variables: 123,
          data: {
            id: "tx",
            amount: 100,
            currency: "COIN",
            status: "pending",
            payos_order_code: 123,
          },
        }}
      />,
    );
    // Initial sync on mount
    expect(onPaymentReturn).toHaveBeenCalledTimes(1);

    for (let i = 0; i < MAX_PENDING_POLLS; i++) {
      act(() => {
        vi.advanceTimersByTime(PENDING_POLL_INTERVAL_MS);
      });
    }
    expect(onPaymentReturn).toHaveBeenCalledTimes(1 + MAX_PENDING_POLLS);

    // Bounded: advancing further does not trigger extra polls
    act(() => {
      vi.advanceTimersByTime(PENDING_POLL_INTERVAL_MS * 3);
    });
    expect(onPaymentReturn).toHaveBeenCalledTimes(1 + MAX_PENDING_POLLS);
    expect(screen.getByText(/Automatic checks paused/i)).toBeInTheDocument();

    // Clicking Check again manually triggers another check and restarts the poll budget
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(onPaymentReturn).toHaveBeenCalledTimes(2 + MAX_PENDING_POLLS);
  });

  it("keeps the pending order code and shows a restore bar when dismissed before completion", () => {
    const replaceSpy = vi.spyOn(window.history, "replaceState");
    const onPaymentReturn = vi.fn();
    renderWithIntl(
      <PaymentStatusBanner
        onPaymentReturn={onPaymentReturn}
        verification={{
          ...idle,
          variables: 123,
          data: {
            id: "tx",
            amount: 100,
            currency: "COIN",
            status: "pending",
            payos_order_code: 123,
          },
        }}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss payment notification" }),
    );
    expect(replaceSpy).not.toHaveBeenCalled();
    expect(
      screen.getByText("Order #123 is still pending verification."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Check status" }));
    expect(onPaymentReturn).toHaveBeenLastCalledWith({ orderCode: 123 });
    expect(screen.getByText("Payment Pending")).toBeInTheDocument();
    replaceSpy.mockRestore();
  });

  it("provides a tooltip on the icon-only dismiss button and avoids skipped heading levels", () => {
    renderWithIntl(
      <PaymentStatusBanner
        onPaymentReturn={vi.fn()}
        verification={{
          ...idle,
          variables: 123,
          data: {
            id: "tx",
            amount: 100,
            currency: "COIN",
            status: "success",
            payos_order_code: 123,
          },
        }}
      />,
    );
    const dismiss = screen.getByRole("button", {
      name: "Dismiss payment notification",
    });
    expect(dismiss).toHaveAttribute("title", "Dismiss payment notification");
    expect(screen.queryByRole("heading", { level: 4 })).not.toBeInTheDocument();
  });
});
