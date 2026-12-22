# Novedades

Cada mejora visible añade aquí **su propio archivo**, `<tema>.json`, con la lista de cambios en los dos idiomas:

```json
[
  { "es": "Puente H L298N para invertir el giro de un motor.", "en": "L298N H-bridge to reverse a motor." }
]
```

Sin número de versión ni fecha: los pone el orden en que los PR se fusionan en `main`
(`frontend/build/releases.ts`). El primero fusionado después de la 0.13.0 es la 0.14.0, el siguiente
la 0.15.0, etc. No cambies `../releases.json` (versiones hasta la 0.13.0) ni la versión de
`desktop/package.json`.

En una rama el número es provisional. Para corregir una novedad ya publicada edita su archivo; no lo
renombres, porque contaría como una versión nueva.
