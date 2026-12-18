import type { HTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * Page widths for the staff console and athlete portal.
 * - `wide`: dashboards, tables, calendars, grids (matches the event console).
 * - `narrow`: single-column forms and settings, kept readable on large screens.
 */
export const PAGE_WIDTH = {
  wide: "max-w-[1600px]",
  narrow: "max-w-3xl",
} as const;

export type PageWidth = keyof typeof PAGE_WIDTH;

export const pageContainerClass = (width: PageWidth = "wide") =>
  cn("mx-auto w-full min-w-0 overflow-x-clip transition-[max-width] duration-300", PAGE_WIDTH[width]);

type PageContainerProps = HTMLAttributes<HTMLDivElement> & { width?: PageWidth };

export default function PageContainer({ width = "wide", className, ...rest }: PageContainerProps) {
  return <div className={cn(pageContainerClass(width), className)} {...rest} />;
}
