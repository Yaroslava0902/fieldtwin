import { Container, getContainer } from "@cloudflare/containers";

// Сервер FieldTwin (backend) у контейнері: uvicorn слухає порт 8080 (див. Dockerfile).
export class FieldTwin extends Container {
  defaultPort = 8080;
  sleepAfter = "30m"; // після 30 хв без запитів контейнер засинає, і його диск очищується; копії сесій лежать у браузерах
}

export default {
  // Сторінки Cloudflare віддає сам (assets у wrangler.jsonc), сюди доходить решта, тобто /api.
  // Завжди один екземпляр: сесії й аналізи живуть в одному процесі.
  fetch(request, env) {
    const headers = new Headers(request.headers);
    headers.set("x-forwarded-proto", new URL(request.url).protocol.slice(0, -1)); // для прапорця Secure у cookie сесії
    return getContainer(env.FIELDTWIN, "main").fetch(new Request(request, { headers }));
  },
};
