"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type UnsavedChanges = { hasUnsavedChanges: boolean; setHasUnsavedChanges: (value: boolean) => void };

// The default covers the create page, which has an editor but nothing to send.
const QuoteUnsavedChangesContext = createContext<UnsavedChanges>({
  hasUnsavedChanges: false,
  setHasUnsavedChanges: () => {},
});

/**
 * Lets the quote page's SendQuoteDialog know whether its sibling QuoteEditor
 * has edits that aren't saved. Sending always emails the stored quote, so an
 * unsaved price would otherwise look sent without ever reaching the customer.
 */
export function QuoteUnsavedChangesProvider({ children }: { children: ReactNode }) {
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  return (
    <QuoteUnsavedChangesContext.Provider value={{ hasUnsavedChanges, setHasUnsavedChanges }}>
      {children}
    </QuoteUnsavedChangesContext.Provider>
  );
}

export function useHasUnsavedQuoteChanges(): boolean {
  return useContext(QuoteUnsavedChangesContext).hasUnsavedChanges;
}

export function useReportUnsavedQuoteChanges(value: boolean): void {
  const { setHasUnsavedChanges } = useContext(QuoteUnsavedChangesContext);
  useEffect(() => {
    setHasUnsavedChanges(value);
    return () => setHasUnsavedChanges(false);
  }, [value, setHasUnsavedChanges]);
}
