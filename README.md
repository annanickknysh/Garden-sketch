# Скетч сада

Веб-приложение (PWA): растровый план посадок из Procreate → план в метрах → объёмы в линейной перспективе → скетч пером. Всё считается на устройстве, без сервера и аккаунтов.

Документы проекта — в `~/wiki/Проекты/скетч-сада/`: архитектура, требования (UI и UX), план тестирования, макеты.

## Структура

- `src/` — ядро `@garden-sketch/core`: геометрия и линейная перспектива (TypeScript, без зависимостей); собирается `tsc` в `dist`.
- `app/` — приложение: Svelte 5 + Vite + TypeScript + `vite-plugin-pwa`, хранилище — IndexedDB (свой wrapper), роутинг — хеш.
- `test/` — тесты ядра (`tsx --test`), эталоны М-1…М-12 из плана тестирования.

## Разработка

```bash
npm install && npm run build   # ядро
npm test                       # тесты ядра
cd app && npm install
npm run dev                    # локальная разработка
npm run build                  # сборка PWA в app/dist
npm run check                  # svelte-check + tsc
```

Публикация — GitHub Pages: workflows `ci.yml` (typecheck, тесты, сборка) и `deploy.yml` (сборка → Pages).
