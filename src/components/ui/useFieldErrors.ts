"use client";

import { useState } from "react";

/** Messages shown under form fields, by field name. */
export function useFieldErrors() {
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const clearError = (field: string) =>
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  return { errors, setErrors, clearError };
}
