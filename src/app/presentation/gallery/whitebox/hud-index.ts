/** 未選択時は番号を出さず、選択中だけ実番号と総数を返す。 */
export function selectedIndexLabel(position: number, total: number): string | null {
  if (position <= 0) return null;
  const shown = position < 10 ? `0${position}` : String(position);
  return `${shown} / ${total}`;
}
