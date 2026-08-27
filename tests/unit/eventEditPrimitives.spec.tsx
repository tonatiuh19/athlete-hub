/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  FieldGroup,
  FieldRow,
  SectionShell,
  ToggleRow,
} from "@/components/staff/event-edit/primitives";

describe("event-edit density primitives", () => {
  it("SectionShell renders compact title and children", () => {
    render(
      <SectionShell title="Identity" hint="Core event fields">
        <p>Body</p>
      </SectionShell>,
    );
    expect(screen.getByText("Identity")).toBeTruthy();
    expect(screen.getByText("Core event fields")).toBeTruthy();
    expect(screen.getByText("Body")).toBeTruthy();
  });

  it("FieldRow shows error over hint", () => {
    render(
      <FieldRow id="title" label="Title" error="Required" hint="Optional hint">
        <input id="title" />
      </FieldRow>,
    );
    expect(screen.getByText("Required")).toBeTruthy();
    expect(screen.queryByText("Optional hint")).toBeNull();
  });

  it("FieldGroup and ToggleRow render dense chrome", () => {
    render(
      <>
        <FieldGroup title="Location" hint="City first">
          <span>Geo</span>
        </FieldGroup>
        <ToggleRow
          label="MSI"
          description="Interest-free"
          control={<input type="checkbox" aria-label="msi" />}
        />
      </>,
    );
    expect(screen.getByText("Location")).toBeTruthy();
    expect(screen.getByText("MSI")).toBeTruthy();
    expect(screen.getByLabelText("msi")).toBeTruthy();
  });
});
