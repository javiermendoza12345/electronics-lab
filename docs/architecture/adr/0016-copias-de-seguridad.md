# ADR 0016: Copias de seguridad en archivo y en carpeta

- Estado: propuesta (2026-12-22)

## Contexto

Todo vive en IndexedDB del navegador. Borrar sus datos, o cambiar de equipo, pierde los proyectos.
Sin servidor (ADR 0001), la copia tiene que acabar en un archivo de la persona.

## Decisión

**Formato.** Un `.elab.gz`: gzip de texto con un objeto JSON por línea. Cabecera (`elab.backup`,
versión del formato y del formato de proyecto), un registro por línea (`project`, `version`, `part`,
`progress`) y una línea final con el recuento, que delata una copia cortada. Los proyectos pasan por
las mismas migraciones que `.elab.json`. Un registro ilegible se salta y se avisa.

**Carpeta.** Copias completas con fecha en el nombre, no un archivo por proyecto: cada una es de un
mismo instante y borrar algo en la aplicación no borra nada en la carpeta. Se copia cada 10 minutos
si algo cambió, nunca con el almacén vacío. El nombre lleva un identificador del equipo y solo se
borran copias propias, para que dos equipos compartan una carpeta de OneDrive.

- Navegador: File System Access API (Chrome y Edge). Firefox y Safari no la tienen.
- Escritorio: comandos `backup_*` en Rust; la interfaz nunca manda una ruta.

**Restaurar.** Se elige proyecto a proyecto y todo va en una transacción. El proyecto reemplazado
queda como versión en su historial; piezas y progreso se suman a los existentes.

## Consecuencias

- La copia solo se hace con la aplicación abierta.
- El navegador puede retirar el permiso de la carpeta al cerrarse; hay que pulsar **Reanudar**.
- Quedan fuera los ajustes de `localStorage` y las entregas de examen.
