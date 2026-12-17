import {
  createContext,
  useContext,
  useMemo,
  type ReactNode,
} from "react";

export type EventConsoleContextValue = {
  eventId: number;
  active: true;
  /** Loaded event title (breadcrumb in the section header). */
  eventTitle?: string | null;
};

const EventConsoleContext = createContext<EventConsoleContextValue | null>(
  null,
);

export function EventConsoleProvider({
  eventId,
  eventTitle,
  children,
}: {
  eventId: number;
  eventTitle?: string | null;
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({ eventId, eventTitle: eventTitle ?? null, active: true as const }),
    [eventId, eventTitle],
  );
  return (
    <EventConsoleContext.Provider value={value}>
      {children}
    </EventConsoleContext.Provider>
  );
}

export function useEventConsole(): EventConsoleContextValue | null {
  return useContext(EventConsoleContext);
}

export function useEventConsoleRequired(): EventConsoleContextValue {
  const ctx = useContext(EventConsoleContext);
  if (!ctx) {
    throw new Error("useEventConsoleRequired must be used inside EventConsoleLayout");
  }
  return ctx;
}
