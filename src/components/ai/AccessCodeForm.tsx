"use client";

import React, { useState } from "react";
import { saveAccessCode } from "@/lib/ai/accessCode";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";

export function AccessCodeForm({ onSaved }: { onSaved: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError("Enter the code.");
      return;
    }
    saveAccessCode(code.trim());
    onSaved();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3">
      <TextField
        label="Access code"
        type="password"
        autoComplete="current-password"
        hint="The ASSISTANT_ACCESS_CODE set on your server. It is remembered in this browser."
        value={code}
        error={error}
        onChange={(e) => {
          setCode(e.target.value);
          setError(null);
        }}
      />
      <Button type="submit" size="sm">
        Unlock Assistant
      </Button>
    </form>
  );
}
