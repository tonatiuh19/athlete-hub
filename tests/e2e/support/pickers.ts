import { expect, type Locator, type Page } from "@playwright/test";

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

/** Fills a birth date field (Spanish UI): year → month → day. `iso` = YYYY-MM-DD. */
export async function pickBirthDate(page: Page, field: Locator, iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  await field.click();
  await page.getByRole("group", { name: "Elige el año" }).getByRole("button", { name: String(year), exact: true }).click();
  await page.getByRole("group", { name: "Elige el mes" }).getByRole("button", { name: MONTHS[month - 1], exact: true }).click();
  await page.getByRole("gridcell").getByRole("button", { name: new RegExp(`\\b${day} de `) }).click();
  await expect(field).toContainText(String(year));
}
