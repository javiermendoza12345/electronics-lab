# ADR 0012: tutoriales como datos verificados con los motores

## Contexto

El brief pide tutoriales con circuito abrible, ejercicios y evaluación, y prohíbe aparentar
funcionalidades que no existen. Un tutorial cuyo resultado esperado no se comprueba puede quedar
desfasado en cuanto cambia un modelo.

## Decisión

Los tutoriales son objetos TypeScript con su proyecto, sus comprobaciones y sus ejercicios. Las
comprobaciones se ejecutan con los mismos motores que el simulador, tanto en CI (cada resultado
esperado y cada solución de ejercicio) como en el navegador para corregir el proyecto del alumno.
Los textos usan un Markdown reducido que se traduce a elementos de React, sin HTML.

## Consecuencias

- Un cambio en un motor que altere un resultado rompe la prueba del tutorial afectado.
- Los ejercicios solo pueden pedir cambios medibles en el circuito o el programa.
- Los tutoriales que necesitan componentes sin modelo no se publican hasta que el componente exista.
