import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 3000);
const app = createApp();

app.listen(port, () => {
  console.log(`Restosistem (Arquitectura Hexagonal - CU-01) disponible en http://localhost:${port}`);
});
