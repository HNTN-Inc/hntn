/**
 * What the tag sends to tag.sigmere.com/c (short keys keep the script and beacons small).
 * This file is the contract between apps/sigmere-tag/script and the collect endpoint.
 */
export type ConsentCode = "g" | "d" | "u"; // granted | denied | unknown

export interface WireEvent {
  /** event type (EVENT_TYPES) */
  t: string;
  /** epoch ms */
  ts: number;
  /** full URL */
  u: string;
  /** referrer, only on pageviews */
  r?: string;
  /** props */
  p?: Record<string, unknown>;
}

export interface WireBatch {
  /** site key */
  k: string;
  /** visitor id (ephemeral per page when consent is denied) */
  v: string;
  /** session id */
  s: string;
  /** 1 = this batch starts a new session */
  n?: 0 | 1;
  c: ConsentCode;
  /** navigator.webdriver */
  wd?: 0 | 1;
  /** page load time, epoch ms */
  lt?: number;
  /** attribution captured on arrival: landing query params + referrer */
  a?: { q: Record<string, string>; r: string };
  e: WireEvent[];
  /** tag version */
  tv?: string;
}

/** Props on a form_submit event. */
export interface FormSubmitProps {
  /** form identifier (id, name or action path) */
  f?: string;
  /** safe field values, only when consent is granted */
  fields?: Record<string, string>;
  /** field names (never values) */
  fn?: string[];
  /** honeypot filled */
  hp?: 0 | 1;
  /** ms from first interaction to submit */
  ms?: number;
}
