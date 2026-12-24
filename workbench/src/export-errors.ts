export type ExportError = {
  code:
    | "alreadyRunning"
    | "invalidProject"
    | "syncFailed"
    | "spawnFailed"
    | "notFound"
    | "renderFailed"
    | "cancelled"
    | "noProject";
  details?: string;
};
