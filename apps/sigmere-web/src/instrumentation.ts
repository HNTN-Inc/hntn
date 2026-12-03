import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (err, request) => {
  const { logError } = await import("@hntn/core/log");
  await logError(err, {
    app: "sigmere-web",
    route: request.path,
    digest: (err as { digest?: string }).digest,
  });
};
