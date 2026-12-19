export function isHeadTurnedAway({
  yaw,
  pitch,
  calibrated,
  reliable,
  yawThreshold = 30,
  pitchThreshold = 25,
}) {
  if (!calibrated || !reliable || !Number.isFinite(yaw) || !Number.isFinite(pitch)) {
    return null;
  }
  return Math.abs(yaw) > yawThreshold || Math.abs(pitch) > pitchThreshold;
}
