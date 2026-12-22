import type { ObjectType, PlanObject } from "./db";

export interface TypeInfo {
  id: ObjectType;
  /** подпись на кнопке */
  label: string;
  /** высота по умолчанию, метры */
  height: number;
  /** цвет на плане шага 4 */
  color: string;
  /** какому виду объектов подходит */
  kinds: PlanObject["kind"][];
}

export const OBJECT_TYPES: TypeInfo[] = [
  { id: "bush", label: "Куст", height: 1.2, color: "#2f7d4a", kinds: ["plant", "contour"] },
  { id: "tree", label: "Лиственное", height: 5, color: "#1f6f43", kinds: ["plant", "contour"] },
  { id: "conifer", label: "Хвойное", height: 4, color: "#1d6b6b", kinds: ["plant", "contour"] },
  { id: "perennial", label: "Многолетник", height: 0.6, color: "#7a9a2f", kinds: ["plant", "contour"] },
  { id: "grass", label: "Трава", height: 0, color: "#9bb84e", kinds: ["contour", "plant"] },
  { id: "tub", label: "Чан", height: 1.1, color: "#8a5a2b", kinds: ["plant"] },
  { id: "pond", label: "Пруд", height: 0.15, color: "#3a7ca5", kinds: ["pond"] },
  { id: "path", label: "Дорожка", height: 0, color: "#b06f2f", kinds: ["path"] },
  { id: "building", label: "Здание", height: 3, color: "#555555", kinds: ["building"] },
  { id: "other", label: "Другое", height: 1, color: "#8a8a8a", kinds: ["plant", "contour", "pond", "path", "building"] },
];

export function typeInfo(id: ObjectType | undefined): TypeInfo {
  return OBJECT_TYPES.find((t) => t.id === id) ?? OBJECT_TYPES[OBJECT_TYPES.length - 1]!;
}

export function defaultTypeFor(o: PlanObject): ObjectType {
  if (o.kind === "pond") return "pond";
  if (o.kind === "path") return "path";
  if (o.kind === "building") return "building";
  if (o.kind === "contour") return "perennial";
  return "bush";
}

/** Размер объекта для сравнения «похожих» и отображения, в пикселях снимка */
export function sizePx(o: PlanObject): number {
  if (o.polygonPx && o.polygonPx.length) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const q of o.polygonPx) {
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.y > maxY) maxY = q.y;
    }
    return Math.max(maxX - minX, maxY - minY);
  }
  return o.diameterPx;
}

/** Высота «сейчас» по умолчанию — по отношению диаметров колец */
export function ratioHeightNow(o: PlanObject): number | null {
  if (o.kind !== "plant" || !o.innerDiameterPx || !o.diameterPx) return null;
  const h = o.heightM ?? 0;
  return Math.round(h * (o.innerDiameterPx / o.diameterPx) * 10) / 10;
}
