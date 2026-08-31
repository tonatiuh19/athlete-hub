import { useEffect } from "react";

/** Notify parent when a nested Formik (or similar) dirty flag changes. */
export function useFormikDirtyReport(
  dirty: boolean,
  onDirtyChange?: (dirty: boolean) => void,
) {
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    return () => onDirtyChange?.(false);
  }, [onDirtyChange]);
}
