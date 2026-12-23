import { mount } from "svelte";
import "./app.css";
import App from "./App.svelte";

const app = mount(App, {
  target: document.getElementById("app")!,
});

export default app;

// Автообновление: новый service worker (skipWaiting + clientsClaim) забирает
// страницу, но сама страница остаётся со старым бандлом. Перезагружаем её
// один раз, когда управление перешло к новому воркеру. При самой первой
// установке (контроллера ещё не было) не перезагружаем.
if ("serviceWorker" in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) location.reload();
  });
}
