# ADR 0001: Aplicación solo frontend

- Estado: aceptada (2026-12-15)

## Contexto

La plataforma debe funcionar sin cuentas, sin inicio de sesión y sin backend para su funcionamiento principal. Los proyectos personales no pueden salir del navegador.

## Decisión

Toda la funcionalidad corre en el navegador: React + TypeScript + Vite para la UI, Web Workers + WebAssembly para los motores, IndexedDB (Dexie) para persistencia y PWA para uso sin conexión. El despliegue es un hosting estático que solo sirve archivos.

## Consecuencias

- No hay Spring Boot, autenticación, JWT ni base de datos remota.
- Los motores pesados (ngspice, compilador Arduino) se sirven como recursos estáticos versionados y se cachean.
- La seguridad se apoya en el aislamiento de Workers, una CSP estricta y la validación de todo lo importado.
