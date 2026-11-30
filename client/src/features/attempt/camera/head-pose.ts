/**
 * The left or right turn of a head, in degrees, from MediaPipe's facial transformation matrix
 * (4 × 4, column-major). With the rotation R = Ry(yaw) · Rx(pitch) · Rz(roll), R[0][2] is
 * sin(yaw)·cos(pitch) and R[2][2] is cos(yaw)·cos(pitch), so their angle is the yaw alone,
 * whatever the nod. @returns null for a matrix that cannot be read.
 */
export function yawDegrees(matrix: ArrayLike<number>): number | null {
  if (matrix.length < 16) return null;
  // Column-major: element (row, col) is at col * 4 + row.
  const r02 = matrix[8]!;
  const r22 = matrix[10]!;
  if (!Number.isFinite(r02) || !Number.isFinite(r22) || (r02 === 0 && r22 === 0)) return null;
  return (Math.atan2(r02, r22) * 180) / Math.PI;
}
