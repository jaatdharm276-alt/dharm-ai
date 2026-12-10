/**
 * Prevent a stale request's finally block from clearing a newer request's UI state.
 * Returns true only when the finishing request still owns the active controller.
 */
export function finalizeIfCurrentRequest(activeController, requestController, finalize) {
  if (!requestController || activeController !== requestController) return false;
  if (typeof finalize === "function") finalize();
  return true;
}
