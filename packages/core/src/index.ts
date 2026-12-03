export * from "./env";
export * from "./white-label";
export type Role = "owner" | "admin" | "member" | "client_viewer";
export const canEdit = (r: Role) => r === "owner" || r === "admin" || r === "member";
export const canAdmin = (r: Role) => r === "owner" || r === "admin";
