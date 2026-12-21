# ADR 0015: Edición a la vez, versiones y galería sin servidor

- Estado: propuesta (2026-12-21)

## Contexto

Se quiere editar un proyecto entre dos personas a la vez, conservar versiones y compartir
circuitos, sin romper el ADR 0001: ni backend, ni cuentas, ni base de datos remota.

## Decisión

**Edición a la vez.** Conexión directa entre los dos navegadores (WebRTC, canal de datos
cifrado). La señalización es manual: la invitación viaja en un enlace y la respuesta en un código
que se pega. Para conectar fuera de la misma red se consulta un servidor STUN público (Google o
Cloudflare), que solo devuelve la dirección pública; se puede desactivar. No hay TURN: si una red
bloquea las conexiones directas, no se puede conectar.

**Mezcla de cambios.** El proyecto es un documento Yjs (`frontend/src/collab/doc.ts`): una
entrada por pieza, cable, unión y etiqueta, y texto compartido para el código. Los cables que
apuntan a algo borrado se ocultan al leer, sin borrarlos, para que deshacer los recupere. El
historial de deshacer es de instantáneas, así que un cambio ajeno se aplica a todas ellas
(`stores/circuit/merge.ts`): deshacer nunca se lleva lo que hizo la otra persona. Lo recibido se
valida con el esquema del proyecto antes de usarlo.

**Versiones.** Tabla `versions` en IndexedDB. Al guardar se conserva lo que se va a sustituir si
llevaba al menos 5 minutos sin tocarse o si la última versión queda a más de 5 minutos. Se guardan
40 automáticas por proyecto; las que tienen nombre no caducan.

**Galería.** Ver [docs/galeria.md](../../galeria.md).

## Consecuencias

- Yjs y la conexión se cargan bajo demanda; el editor solo incluye un registro ligero.
- Cada persona guarda su propia copia. Si se corta la conexión hay que crear otra invitación, y
  quien se une recibe una copia nueva: no se mezclan cambios hechos por separado.
- Solo dos personas por sesión.
- Si las dos cambian la misma pieza en el mismo instante gana uno de los dos cambios. En Ladder la
  unidad es el conjunto de escalones; en FBD, el conjunto de bloques.
