"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";

// Names for the records in the current URL (a posting's title, an account's name), keyed by the id
// segment, so the header breadcrumb shows "Postings / Java Developer" instead of a raw id. Each page
// that names a record keeps its own entry, so when the posting tabs and the application inside them
// both name the posting, leaving the application does not wipe the name the tabs still show. Two
// contexts: a page that names its record never re-renders when the names change.
type Entry = { id: string; label: string };
type Labels = Readonly<Record<string, string>>;
const LabelsContext = createContext<Labels>({});
const SetLabelContext = createContext<
  ((owner: string, entry: Entry | null) => void) | null
>(null);

export function BreadcrumbLabelsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [entries, setEntries] = useState<Readonly<Record<string, Entry>>>({});
  const setLabel = useCallback((owner: string, entry: Entry | null) => {
    setEntries((current) => {
      const existing = current[owner];
      if (entry === null) {
        if (!existing) return current;
        const next = { ...current };
        delete next[owner];
        return next;
      }
      if (existing?.id === entry.id && existing.label === entry.label)
        return current;
      return { ...current, [owner]: entry };
    });
  }, []);
  const labels = useMemo(() => {
    const byId: Record<string, string> = {};
    for (const { id, label } of Object.values(entries)) byId[id] = label;
    return byId;
  }, [entries]);
  return (
    <SetLabelContext.Provider value={setLabel}>
      <LabelsContext.Provider value={labels}>{children}</LabelsContext.Provider>
    </SetLabelContext.Provider>
  );
}

export function useBreadcrumbLabels() {
  return useContext(LabelsContext);
}

// Call from the page that shows the record, once its name is known. The name is dropped when the
// page unmounts, so a stale title never lingers on the next page.
export function useBreadcrumbLabel(
  id: string | null | undefined,
  label: string | null | undefined,
) {
  const setLabel = useContext(SetLabelContext);
  const owner = useId();
  const name = label?.trim();
  useEffect(() => {
    if (!setLabel || !id || !name) return;
    setLabel(owner, { id, label: name });
    return () => setLabel(owner, null);
  }, [setLabel, owner, id, name]);
}
