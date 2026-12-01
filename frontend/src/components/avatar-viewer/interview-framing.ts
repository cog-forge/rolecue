/** Static upper-body framing. No animation or seated-skeleton contract is assumed. */
export function interviewFraming(
  height: number,
  floor: number,
  roomWidth: number,
  viewportHeight: number,
  close: boolean,
) {
  // Match the room's desktop grid breakpoint. The stage itself can be narrower than the room.
  const mobile = roomWidth < 1024;
  return {
    targetY: floor + height * (mobile ? 0.84 : 0.78),
    eyeY: floor + height * (mobile ? 0.86 : 0.84),
    distance: height * (mobile ? (close ? 1.35 : 1.65) : close ? 1.02 : 1.16),
    offsetY: mobile ? viewportHeight * 0.17 : 0,
  };
}
