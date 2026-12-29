export function decideSkipTo(stepReady: boolean, destinationReady: boolean): "step" | "skip" | "wait" {
  return stepReady ? "step" : destinationReady ? "skip" : "wait";
}
