// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import i18n from "@/i18n";
import DatePickerField from "@/components/ui/date-picker-field";
import MonthPickerField from "@/components/ui/month-picker-field";

const onChange = vi.fn();
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const day = (n: number) => within(screen.getByRole("grid")).getByRole("button", { name: new RegExp(`\\b${n} de `) });

function BirthDate({ initial = "" }) {
  const [value, setValue] = useState(initial);
  return <DatePickerField id="dob" variant="birthDate" value={value} onChange={(v) => { onChange(v); setValue(v); }} />;
}
const openField = () => fireEvent.click(document.getElementById("dob")!);

beforeAll(async () => {
  window.matchMedia ??= vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;
  await i18n.changeLanguage("es");
});
afterEach(() => {
  cleanup();
  onChange.mockClear();
});

describe("date pickers", () => {
  it("birth date asks year, month, then day", () => {
    render(<BirthDate />);
    openField();
    expect(screen.queryByRole("grid")).toBeNull();
    click("1985");
    click("Marzo");
    fireEvent.click(day(15));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("1985-03-15");
  });

  it("tapping the selected day keeps the date", () => {
    render(<BirthDate initial="1998-12-15" />);
    openField();
    fireEvent.click(day(15));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("1998-12-15");
  });

  it("clears from the field without opening the panel", () => {
    render(<BirthDate initial="1998-12-15" />);
    click("Limpiar");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("");
    expect(screen.queryByRole("grid")).toBeNull();
  });

  it("month picker blocks past months and returns YYYY-MM", () => {
    render(<MonthPickerField id="dob" value="2027-05" min="2027-03" onChange={onChange} />);
    openField();
    expect((screen.getByRole("button", { name: "Febrero" }) as HTMLButtonElement).disabled).toBe(true);
    click("Agosto");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("2027-08");
  });
});
