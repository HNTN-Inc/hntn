"use client";
import { useEffect, useState } from "react";

/** When the form was shown, so instant bot submissions can be ignored. */
export function StartedAt() {
  const [t, setT] = useState("");
  useEffect(() => setT(String(Date.now())), []);
  return <input type="hidden" name="t" value={t} />;
}
