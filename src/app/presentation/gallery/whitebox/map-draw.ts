/** 地図上のカメラ向き。+Z が下なので、視線の canvas 角を返す。 */
export function mapHeadingAngle(yaw: number): number {
  return Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
}

export function mapAriaLabel(clear: boolean): string {
  return clear
    ? 'ミニマップ。三角は現在地と向き、輪は選択中の作品、点はほかの作品'
    : 'ミニマップ。点は作品、円は現在地';
}
