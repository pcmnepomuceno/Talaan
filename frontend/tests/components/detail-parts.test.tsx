// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { DetailHeader } from "../../src/components/detail-parts";
import type { Application } from "../../src/lib/types";

const app: Application = {
  id: 1, job_name: "First job", company: "Pinagsama Tech", status: "applied", salary: null, mode_of_work: null, date_applied: null,
  contact_website: null, job_url: null, contact_email: null, remarks: null, created_at: "", updated_at: "",
};

// Finding 12: `disabled` greyed out nothing, so Edit and Delete looked usable while they did nothing.
it("disabled marks Edit and Delete aria-disabled and ignores clicks on both", async () => {
  const onDelete = vi.fn();
  render(<DetailHeader application={app} editHref="/x" onDelete={onDelete} disabled />);
  const edit = screen.getByRole("link", { name: "Edit application" });
  const del = screen.getByRole("button", { name: "Delete application" });
  expect(edit.getAttribute("aria-disabled")).toBe("true");
  expect(del.getAttribute("aria-disabled")).toBe("true");
  expect(fireEvent.click(edit)).toBe(false); // default prevented: no navigation
  await userEvent.click(del);
  expect(onDelete).not.toHaveBeenCalled();
});

it("enabled has no aria-disabled and Delete acts", async () => {
  const onDelete = vi.fn();
  render(<DetailHeader application={app} editHref="/x" onDelete={onDelete} />);
  expect(screen.getByRole("link", { name: "Edit application" }).getAttribute("aria-disabled")).toBeNull();
  expect(screen.getByRole("button", { name: "Delete application" }).getAttribute("aria-disabled")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Delete application" }));
  expect(onDelete).toHaveBeenCalledTimes(1);
});
