# ADR 0004: Formato de proyecto versionado

- Estado: aceptada (2026-12-15)

## Decisión

- Formato `elab.project`, `formatVersion` entero. Fuente de verdad: esquema Zod en `packages/schema` (objetos estrictos). Se genera `docs/schema/project-1.schema.json` con `pnpm schema:generate`.
- Importación en siete pasos: límite de tamaño, JSON válido, formato, versión soportada, migraciones encadenadas, validación de esquema, integridad referencial. Nunca lanza: devuelve errores con ruta.
- Huella SHA-256 sobre el JSON canónico del proyecto para detectar corrupción. No es firma: no hay cuentas.
- Tipos de componente desconocidos se conservan con un aviso, nunca se descartan en silencio.

## Consecuencias

Cada cambio incompatible sube `formatVersion` y añade una migración pura con fixture y prueba.
