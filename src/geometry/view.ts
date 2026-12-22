/**
 * Линейная перспектива: перевод точек плана (в метрах) в координаты картинки.
 *
 * Мир: x — на восток, y — на север, z — вверх. Картинка: u — вправо, v — вниз.
 * Две формулы из архитектуры:
 *   u = W/2 + F * s / d
 *   v = v0  + F * (h - z) / d
 * где d — расстояние вдоль взгляда, s — смещение вправо, h — высота глаз,
 * F = W / (2 * tan(fov / 2)), v0 — уровень горизонта.
 *
 * Формулы проверены эталонами М-1…М-12 плана тестирования.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ViewSpec {
  /** точка, откуда смотрим (x — восток, y — север), метры */
  from: Vec2;
  /** точка, куда смотрим, метры (задаёт только направление) */
  to: Vec2;
  /** высота глаз, метры */
  eyeHeight: number;
  /** угол обзора по горизонтали, градусы */
  fovDeg: number;
  /** ширина и высота картинки в точках */
  width: number;
  height: number;
  /** глубина отрисовки от глаза, метры */
  depth: number;
}

export interface Camera {
  from: Vec2;
  dir: Vec2;
  right: Vec2;
  eyeHeight: number;
  fovDeg: number;
  width: number;
  height: number;
  depth: number;
  /** фокус в точках */
  F: number;
  /** уровень горизонта (по умолчанию посередине) */
  v0: number;
}

export interface Projected {
  u: number;
  v: number;
  /** расстояние вдоль взгляда, метры */
  d: number;
  /** смещение вправо, метры */
  s: number;
}

export function focalPx(width: number, fovDeg: number): number {
  return width / (2 * Math.tan((fovDeg * Math.PI) / 360));
}

export function makeCamera(spec: ViewSpec): Camera {
  const dx = spec.to.x - spec.from.x;
  const dy = spec.to.y - spec.from.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) {
    throw new Error("Точки «от» и «к» совпадают: взгляд не задан");
  }
  const dir = { x: dx / len, y: dy / len };
  // правый вектор: взгляд на север (0, 1) → восток (1, 0); на восток (1, 0) → юг (0, -1)
  const right = { x: dir.y, y: -dir.x };
  return {
    from: spec.from,
    dir,
    right,
    eyeHeight: spec.eyeHeight,
    fovDeg: spec.fovDeg,
    width: spec.width,
    height: spec.height,
    depth: spec.depth,
    F: focalPx(spec.width, spec.fovDeg),
    v0: spec.height / 2,
  };
}

/** Расстояние от глаза вдоль взгляда и смещение вправо (метры). */
export function toCameraSpace(p: Vec3, cam: Camera): { d: number; s: number } {
  const rx = p.x - cam.from.x;
  const ry = p.y - cam.from.y;
  return {
    d: rx * cam.dir.x + ry * cam.dir.y,
    s: rx * cam.right.x + ry * cam.right.y,
  };
}

/**
 * Проекция точки. Точки за глазом (d <= 0) не проецируются: возвращается null —
 * такие точки и объекты обрезаются перед отрисовкой (М-11).
 */
export function projectPoint(p: Vec3, cam: Camera): Projected | null {
  const { d, s } = toCameraSpace(p, cam);
  if (d <= 0) return null;
  return {
    u: cam.width / 2 + (cam.F * s) / d,
    v: cam.v0 + (cam.F * (cam.eyeHeight - p.z)) / d,
    d,
    s,
  };
}

/** Проекция точки на земле (z = 0). */
export function projectGround(x: number, y: number, cam: Camera): Projected | null {
  return projectPoint({ x, y, z: 0 }, cam);
}

/** Расстояние по плану между двумя точками, метры. */
export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Глубина объекта: считается по его ближнему краю относительно глаза.
 * Если ближний край ближе depth — объект рисуется целиком (М-12),
 * иначе не рисуется.
 */
export function isDrawn(nearDistance: number, cam: Camera): boolean {
  return nearDistance < cam.depth;
}
