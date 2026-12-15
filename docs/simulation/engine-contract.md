# Contrato de motores

Código: `frontend/src/simulation/core/`.

- `SimulationEngine<TInput, TResult>`: `init`, `load` (valida, devuelve `Diagnostic[]`), `run` (iterable asíncrono de `SimulationEvent`), `step`/`setInput` opcionales para modo interactivo, `stop`, `dispose`.
- `exposeEngine(engine, self)`: dentro del Worker. Serializa llamadas y convierte excepciones en mensajes `fail`.
- `EngineClient`: en el hilo principal. Aplica `ResourceLimits.maxWallTimeMs`: si se supera, termina el Worker (libera también la memoria WASM) y el cliente queda inutilizable.
- `EngineRegistry`: elige motor por análisis y por tipos de componente soportados; `unsupported()` dice qué falta, en lugar de inventar resultados.
- Los resultados `Float64Array` se envían como `Transferable` (sin copia).

`Diagnostic.source` distingue errores del circuito, del código y del motor.

## Añadir un motor

1. Implementar `SimulationEngine` en `simulation/engines/<id>/`.
2. Crear `simulation/workers/<id>.worker.ts` con `exposeEngine`.
3. Declarar un `EngineDescriptor` y exportarlo en `simulation/index.ts`.
4. Registrar el descriptor en `app/engines.ts`.
5. Añadir pruebas de precisión contra soluciones analíticas.
