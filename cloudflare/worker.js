import { Container, getContainer } from "@cloudflare/containers";

// FieldTwin у контейнері: uvicorn слухає порт 8080 (див. Dockerfile).
export class FieldTwin extends Container {
  defaultPort = 8080;
  sleepAfter = "30m"; // після 30 хв без запитів контейнер засинає, і його диск очищується
}

export default {
  // Завжди один і той самий екземпляр: SQLite і аналізи живуть в одному процесі.
  fetch(request, env) {
    return getContainer(env.FIELDTWIN, "main").fetch(request);
  },
};
